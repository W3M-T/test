/**
 * App Store and Google Play screenshots, taken from the app itself.
 *
 * The app runs on the web through react-native-web, and the iPhone and Android apps look the
 * same, so this exports the app for the web in demo mode (the parent demo content in
 * packages/core/src/demo.ts, never real people's pods), opens it at phone size and captures each
 * scene with a phone status bar, laid out with that phone's safe area.
 *
 *   npm run store:screenshots -w apps/mobile            (export, then capture)
 *   npm run store:screenshots -w apps/mobile -- --skip-export   (reuse the last export)
 *
 * Writes store/screenshots/ios/NN-name.jpg (6.9" iPhone, 1320 × 2868) and
 * store/screenshots/android/NN-name.jpg (1080 × 2160). store.config.json lists the iPhone ones,
 * so `eas metadata:push` uploads them; the Android ones go up in the Play Console.
 *
 * Needs Playwright (require('playwright')) with Chromium.
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const APP = path.resolve(__dirname, '..');
const DIST = path.join(os.tmpdir(), 'poddn-store-web');
const OUT = path.join(APP, 'store/screenshots');
const PORT = 8731;

const DEVICES = {
  // 6.9" iPhone: 440 × 956 points at 3x. Insets as on an iPhone with the Dynamic Island.
  ios: { width: 440, height: 956, scale: 3, top: 62, bottom: 34, bar: 'ios' },
  // A large Android phone within Play's 2:1 limit: 400 × 800 dp at 2.7x = 1080 × 2160.
  android: { width: 400, height: 800, scale: 2.7, top: 28, bottom: 16, bar: 'android' },
};

const MAYA = '00000000-0000-4000-9000-000000000002';

/** Each scene: a route, then optional steps once it has drawn. Order = store order. */
const SCENES = [
  { name: 'feed', path: '/', steps: (page, d) => openFeedAt(page, 'Connection before correction', d) },
  { name: 'conversation', path: `/blurb/${MAYA}` },
  { name: 'record', path: '/record', steps: recordFor(6200) },
  { name: 'discover', path: '/discover' },
  { name: 'hands-free', path: '/hands-free' },
  { name: 'profile', path: '/u/maya.talks' },
];

/** Starts a recording (the browser's stand-in microphone) and lets it run, so the clock and level show. */
function recordFor(ms) {
  return async (page) => {
    await page.getByRole('button', { name: 'Start recording' }).click();
    await page.waitForTimeout(ms);
  };
}

async function openFeedAt(page, title, d) {
  // The feed pages one pod per screen; move down until the pod with this title is on screen.
  const onScreen = async () => {
    for (const el of await page.getByText(title, { exact: false }).all()) {
      const box = await el.boundingBox().catch(() => null);
      if (box && box.y >= 0 && box.y + box.height <= d.height) return true;
    }
    return false;
  };
  for (let i = 0; i < 14; i++) {
    if (await onScreen()) return;
    await page.mouse.move(d.width / 2, d.height / 2);
    await page.mouse.wheel(0, d.height);
    await page.waitForTimeout(1200);
  }
  throw new Error(`feed never reached “${title}”`);
}

function statusBar(kind) {
  const time = '<span style="font-weight:600;letter-spacing:-0.2px">9:41</span>';
  const signal = '<svg width="18" height="12" viewBox="0 0 18 12"><rect x="0" y="8" width="3" height="4" rx="1" fill="#fff"/><rect x="5" y="5.5" width="3" height="6.5" rx="1" fill="#fff"/><rect x="10" y="3" width="3" height="9" rx="1" fill="#fff"/><rect x="15" y="0" width="3" height="12" rx="1" fill="#fff"/></svg>';
  const wifi = '<svg width="16" height="12" viewBox="0 0 16 12"><path d="M8 11.5 5.6 9.1a3.4 3.4 0 0 1 4.8 0z" fill="#fff"/><path d="M3.5 7a6.4 6.4 0 0 1 9 0l-1.5 1.5a4.3 4.3 0 0 0-6 0z" fill="#fff"/><path d="M1.2 4.6a9.6 9.6 0 0 1 13.6 0l-1.5 1.5a7.5 7.5 0 0 0-10.6 0z" fill="#fff"/></svg>';
  const battery = '<svg width="27" height="13" viewBox="0 0 27 13"><rect x="0.5" y="0.5" width="23" height="12" rx="3.5" fill="none" stroke="rgba(255,255,255,.4)"/><rect x="2" y="2" width="20" height="9" rx="2" fill="#fff"/><path d="M25 4.5v4a2 2 0 0 0 0-4z" fill="rgba(255,255,255,.5)"/></svg>';
  if (kind === 'ios') {
    return `<div style="position:fixed;left:0;right:0;top:0;height:54px;z-index:2147483647;pointer-events:none;display:flex;align-items:center;justify-content:space-between;padding:6px 34px 0 52px;box-sizing:border-box;color:#fff;font:17px -apple-system,'SF Pro Text','Inter',system-ui,sans-serif">
      ${time}<span style="display:flex;gap:7px;align-items:center">${signal}${wifi}${battery}</span></div>
      <div style="position:fixed;left:50%;top:11px;width:126px;height:37px;margin-left:-63px;border-radius:20px;background:#000;z-index:2147483647;pointer-events:none"></div>`;
  }
  return `<div style="position:fixed;left:0;right:0;top:0;height:28px;z-index:2147483647;pointer-events:none;display:flex;align-items:center;justify-content:space-between;padding:0 16px;box-sizing:border-box;color:#fff;font:14px 'Roboto','Inter',system-ui,sans-serif">
    ${time}<span style="display:flex;gap:6px;align-items:center;transform:scale(.85);transform-origin:right center">${wifi}${signal}${battery}</span></div>`;
}

function serve(root) {
  const types = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.m4a': 'audio/mp4', '.json': 'application/json', '.ttf': 'font/ttf', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.mp3': 'audio/mpeg' };
  return http.createServer((req, res) => {
    let file = path.join(root, decodeURIComponent(req.url.split('?')[0]));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  }).listen(PORT);
}

async function main() {
  const skipExport = process.argv.includes('--skip-export');
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  try {
    for (const [kind, d] of Object.entries(DEVICES)) {
      // One export per device: the app lays itself out with that phone's safe area
      // (src/lib/store-shot-insets.tsx).
      const dist = path.join(DIST, kind);
      if (!skipExport) {
        fs.rmSync(dist, { recursive: true, force: true });
        execFileSync('npx', ['expo', 'export', '-p', 'web', '--output-dir', dist], {
          cwd: APP, stdio: ['ignore', 'ignore', 'inherit'],
          env: { ...process.env, EXPO_PUBLIC_DEMO: '1', EXPO_PUBLIC_STORE_INSETS: `${d.top},${d.bottom}`, CI: '1' },
        });
      }
      const server = serve(dist);
      const dir = path.join(OUT, kind);
      fs.rmSync(dir, { recursive: true, force: true });
      fs.mkdirSync(dir, { recursive: true });
      const context = await browser.newContext({
        viewport: { width: d.width, height: d.height }, deviceScaleFactor: d.scale, isMobile: false, hasTouch: true,
        // isMobile off: a mobile viewport widens to fit wide content and zooms the whole page out.
        colorScheme: 'dark', locale: 'en-US', timezoneId: 'America/New_York', permissions: ['microphone'],
      });
      const page = await context.newPage();
      page.on('pageerror', (e) => console.warn(`[${kind}] page error: ${e.message}`));
      let n = 0;
      for (const scene of SCENES) {
        await page.goto(`http://localhost:${PORT}${scene.path}`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(1800);
        if (scene.steps) await scene.steps(page, d);
        await page.evaluate((html) => {
          document.getElementById('__store_bar')?.remove();
          const bar = document.createElement('div');
          bar.id = '__store_bar';
          bar.innerHTML = html;
          document.body.appendChild(bar);
        }, statusBar(d.bar));
        await page.waitForTimeout(400);
        n += 1;
        const file = path.join(dir, `${String(n).padStart(2, '0')}-${scene.name}.jpg`);
        // JPEG: no alpha channel (the stores want none) and a fraction of the size.
        await page.screenshot({ path: file, type: 'jpeg', quality: 92 });
        console.log(`${kind}: ${path.relative(APP, file)}`);
      }
      await context.close();
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => { console.error(err); process.exit(1); });
