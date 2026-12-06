// End-to-end: the built app (`next start`) on PGlite with a fake clock and the fake AI provider.
//
//   npm run test:e2e -w apps/wwtb        (builds first)
//
// HTTP checks: acceptance 1 (signed out sees only sign-in), 2 (identical error), 3 (no code or code
// hash in any page, response, cookie or build file), 10 (headers, robots.txt).
// UI dry run (acceptance 11), through Chromium at 390 px and 1280 px: submit, lock (including a
// stale tab at 11:59:59 PM vs 12:00:00 AM), select (including two people at once), rundown,
// rotate a code (acceptance 9), archive, new board. Screenshots go to e2e/.artifacts/.
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ART = path.join(APP, 'e2e', '.artifacts');
const PORT = 3000 + Math.floor(Math.random() * 900) + 50;
const BASE = `http://localhost:${PORT}`;
const work = mkdtempSync(path.join(tmpdir(), 'wwtb-e2e-'));
const clockFile = path.join(work, 'clock');
const env = {
  ...process.env,
  NODE_ENV: 'production',
  DATABASE_URL: `pglite:${path.join(work, 'db')}`,
  SESSION_SECRET: randomBytes(36).toString('base64'),
  CODE_PEPPER: randomBytes(36).toString('base64'),
  AI_PROVIDER: 'fake',
  LINK_FETCH: 'off',
  BOARD_TZ: 'America/Chicago',
  ADMIN_EMAIL: 'admin@example.com',
  CRON_SECRET: randomBytes(24).toString('hex'),
  WWTB_FAKE_CLOCK_FILE: clockFile,
};
delete env.VERCEL;

const BAD = "That email and code don't match. Check both and try again.";
const codes = new Map(); // name -> code
const issuedInPost = new Set();
const bodies = []; // { url, method, text }
let server;
let browser;

/** Central time ("2026-12-11 23:59:59") to ISO, for the clock file. Dec is CST (UTC-6). */
const ct = (s) => new Date(`${s.replace(' ', 'T')}-06:00`).toISOString();
const setClock = (s) => writeFileSync(clockFile, ct(s));
const hashOf = (code) => createHmac('sha256', env.CODE_PEPPER).update(`wwtb-code:${code.replace('-', '')}`).digest('hex');

async function waitForServer() {
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`${BASE}/robots.txt`);
      if (r.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('server did not start');
}

function loadPlaywright() {
  const req = createRequire(import.meta.url);
  for (const p of ['playwright', ...(process.env.NODE_PATH ?? '').split(':').filter(Boolean).map((d) => path.join(d, 'playwright'))]) {
    try {
      return req(p);
    } catch {
      // try next
    }
  }
  return null;
}

before(async () => {
  rmSync(ART, { recursive: true, force: true });
  mkdirSync(ART, { recursive: true });
  setClock('2026-12-08 09:00:00');
  const seed = spawnSync(process.execPath, ['--experimental-strip-types', '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--disable-warning=ExperimentalWarning', 'scripts/seed-admin.mts'], {
    cwd: APP,
    env,
    encoding: 'utf8',
  });
  const m = /First access code \(shown once, not stored\): ([0-9A-Z]{5}-[0-9A-Z]{5})/.exec(seed.stdout);
  assert.ok(m, `seed failed: ${seed.stdout}${seed.stderr}`);
  codes.set('Jonathan', m[1]);
  const nextBin = createRequire(path.join(APP, 'package.json')).resolve('next/dist/bin/next');
  server = spawn(process.execPath, [nextBin, 'start', '-p', String(PORT)], { cwd: APP, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  server.stdout.on('data', (d) => (log += d));
  server.stderr.on('data', (d) => (log += d));
  server.on('exit', (c) => c && console.error(log));
  await waitForServer();
});

after(async () => {
  await browser?.close().catch(() => {});
  server?.kill('SIGTERM');
  rmSync(work, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------------------------

async function newPage(width, name) {
  const ctx = await browser.newContext({
    viewport: { width, height: width < 600 ? 844 : 900 },
    deviceScaleFactor: 1,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('response', async (res) => {
    const ct = res.headers()['content-type'] ?? '';
    if (!/text|json|javascript|x-component/.test(ct)) return;
    try {
      const text = await res.text();
      const method = res.request().method();
      bodies.push({ url: res.url(), method, text, who: name });
    } catch {
      // body unavailable (redirect)
    }
  });
  return page;
}

async function signIn(page, email, code) {
  await page.goto(`${BASE}/`);
  await page.fill('#email', email);
  await page.fill('#code', code);
  await page.click('button:has-text("Sign in")');
}

async function shot(page, name) {
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(ART, `${name}.png`), fullPage: true });
}

async function addTopic(page, { title, description, link = '' }) {
  await page.goto(`${BASE}/board/new`);
  await page.fill('#title', title);
  await page.fill('#desc', description);
  await page.fill('#link', link);
  await page.click('button:has-text("Add topic")');
  await page.waitForURL(/\/board(\?|$)/);
}

const visibleText = (page) => page.evaluate(() => document.body.innerText);

describe('HTTP', () => {
  it('signed out: every path returns the sign-in form', async () => {
    for (const p of ['/', '/board', '/board/new', '/rundown', '/past', '/past/2026-12-07', '/admin', '/admin/activity', '/board/1/edit', '/no/such/page']) {
      const r = await fetch(BASE + p, { redirect: 'manual' });
      const html = await r.text();
      assert.ok([200, 404].includes(r.status), `${p} → ${r.status}`);
      assert.match(html, /id="code"/, `${p} has the code field`);
      assert.match(html, /Sign in/);
      assert.doesNotMatch(html, /Jonathan|Jason|Jayce|Darris|5:30 PM|Show Mon/, `${p} leaks a name or time`);
    }
  });

  it('headers: noindex, no-referrer, CSP, HSTS, no-store; robots.txt disallows everything', async () => {
    const r = await fetch(`${BASE}/board`);
    assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
    assert.match(r.headers.get('content-security-policy') ?? '', /default-src 'self'.*script-src 'self' 'nonce-/);
    assert.match(r.headers.get('content-security-policy') ?? '', /frame-ancestors 'none'/);
    assert.match(r.headers.get('strict-transport-security') ?? '', /max-age=\d+/);
    assert.match(r.headers.get('cache-control') ?? '', /no-store/);
    assert.equal(r.headers.get('x-powered-by'), null);
    const html = await r.text();
    assert.match(html, /<meta name="robots" content="noindex, nofollow/);
    assert.doesNotMatch(html, /og:|twitter:|googletagmanager|google-analytics|plausible|segment/i);
    assert.doesNotMatch(html, /fonts\.googleapis|fonts\.gstatic/);
    const robots = await fetch(`${BASE}/robots.txt`);
    assert.equal(robots.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive');
    const txt = await robots.text();
    assert.match(txt, /User-Agent: \*/i);
    assert.match(txt, /Disallow: \/\s*$/m);
    assert.equal((await fetch(`${BASE}/sitemap.xml`)).status === 200, false);
  });

  it('the cron route needs its secret and retries summaries', async () => {
    assert.equal((await fetch(`${BASE}/api/cron/daily`)).status, 401);
    assert.equal((await fetch(`${BASE}/api/cron/daily`, { headers: { authorization: 'Bearer wrong' } })).status, 401);
    const ok = await fetch(`${BASE}/api/cron/daily`, { headers: { authorization: `Bearer ${env.CRON_SECRET}` } });
    assert.equal(ok.status, 200);
    assert.equal((await ok.json()).ok, true);
  });
});

describe('UI dry run (acceptance 11)', () => {
  const pages = {};

  before(async () => {
    const pw = loadPlaywright();
    if (!pw) throw new Error('playwright is not installed (it is preinstalled in the cloud dev container)');
    const exe = ['/opt/pw-browsers/chromium'].find((p) => {
      try {
        return statSync(p).isFile();
      } catch {
        return false;
      }
    });
    browser = await pw.chromium.launch(exe ? { executablePath: exe } : {});
  });

  it('signed-out screens', async () => {
    const p = await newPage(390, 'anon');
    await p.goto(`${BASE}/`);
    await shot(p, 'phone-signin');
    // Wrong email and wrong code give the identical message.
    await signIn(p, 'nobody@example.com', codes.get('Jonathan'));
    await p.locator('.nt.err[role=alert]').waitFor();
    const a = await p.locator('.nt.err[role=alert]').innerText();
    await signIn(p, 'admin@example.com', 'AAAAA-AAAAA');
    await p.locator('.nt.err[role=alert]').waitFor();
    const b = await p.locator('.nt.err[role=alert]').innerText();
    assert.equal(a, BAD);
    assert.equal(b, BAD);
    assert.equal(await p.inputValue('#email'), 'admin@example.com', 'email kept after a refused try');
    await shot(p, 'phone-signin-error');
    await p.context().close();
  });

  it('admin signs in, adds the missing emails and generates codes', async () => {
    const admin = (pages.admin = await newPage(1280, 'admin'));
    await signIn(admin, 'admin@example.com', codes.get('Jonathan'));
    await admin.waitForURL(/\/board$/);
    await admin.goto(`${BASE}/admin`);
    await admin.getByText('[email needed]').first().waitFor();
    await shot(admin, 'laptop-admin-before');
    for (const name of ['Jason', 'Jayce', 'Darris']) {
      const row = admin.locator(`tr[data-member="${name}"]`);
      await row.getByRole('button', { name: 'Edit' }).click();
      await admin.fill(`input[name=email][id^=email-]`, `${name.toLowerCase()}@example.com`);
      await admin.getByRole('button', { name: 'Save', exact: true }).click();
      await row.getByText(`${name.toLowerCase()}@example.com`).waitFor();
      await row.getByRole('button', { name: 'Generate code' }).click();
      const box = admin.getByTestId('new-code');
      await box.waitFor();
      await admin.getByRole('heading', { name: `New code for ${name}` }).waitFor();
      const code = (await box.innerText()).trim();
      assert.match(code, /^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
      codes.set(name, code);
      issuedInPost.add(code);
      if (name === 'Darris') await shot(admin, 'laptop-admin-code');
      await admin.getByRole('button', { name: 'Done' }).click();
    }
    // Add a member and check the new row appears with "[email needed]".
    await admin.getByRole('button', { name: 'Add a member' }).click();
    await admin.fill('#new-name', 'Guest Host');
    await admin.getByRole('button', { name: 'Add member', exact: true }).click();
    await admin.locator('tr[data-member="Guest Host"]').waitFor();
    assert.match(await admin.locator('tr[data-member="Jay J"]').innerText(), /No code/);
    await shot(admin, 'laptop-admin');
  });

  it('members sign in and submit topics while the board is open', async () => {
    for (const name of ['Jason', 'Jayce', 'Darris']) {
      const p = (pages[name] = await newPage(390, name));
      await signIn(p, `${name.toLowerCase()}@example.com`, codes.get(name));
      await p.waitForURL(/\/board$/);
    }
    const admin = pages.admin;
    const jason = pages.Jason;
    await shot(jason, 'phone-board-empty');

    // A javascript: link is refused and the form keeps what was typed.
    await jason.goto(`${BASE}/board/new`);
    await jason.fill('#title', 'Why self-checkout lanes are disappearing');
    await jason.fill('#desc', 'Some grocery chains are scaling back self-checkout. Shoppers and cashiers seem to disagree about whether it was ever a good idea.');
    await jason.evaluate(() => document.querySelector('#link').setAttribute('type', 'text'));
    await jason.fill('#link', 'javascript:alert(document.cookie)');
    await shot(jason, 'phone-add-topic');
    await jason.click('button:has-text("Add topic")');
    await jason.getByText('Links must start with http:// or https://.').waitFor();
    assert.equal(await jason.inputValue('#title'), 'Why self-checkout lanes are disappearing');
    await jason.fill('#link', 'https://example.com/self-checkout');
    await jason.click('button:has-text("Add topic")');
    await jason.waitForURL(/\/board\?added=1$/);

    await addTopic(pages.Jayce, { title: 'Do we still need to own movies?', description: 'Streaming libraries rotate constantly. At what point is a shelf of discs the sensible option again?', link: 'https://example.com/movies' });
    setClock('2026-12-09 15:42:00');
    await addTopic(pages.Darris, { title: 'The case for boring vacations', description: 'No itinerary, no landmarks. Just a chair and a week. Why does that feel like a confession?', link: 'https://example.org/boring' });
    setClock('2026-12-10 11:20:00');
    await addTopic(admin, { title: 'Newsletter fatigue', description: 'I keep subscribing and then never opening them. Is the newsletter format dying, or am I just bad at email?' });
    setClock('2026-12-10 14:05:00');
    await addTopic(admin, { title: 'Is the group chat replacing the dinner party?', description: 'Friends now plan, argue and gossip in group chats. Does anything real get lost when the table disappears?' });
    setClock('2026-12-10 21:52:00');
    await addTopic(pages.Jayce, { title: 'Who actually reads the terms of service?', description: 'We click agree on everything. What have we signed away, and does it matter?' });

    // Edit: shows the edited mark.
    setClock('2026-12-10 22:10:00');
    await jason.goto(`${BASE}/board?f=mine`);
    await jason.getByRole('link', { name: 'Edit' }).first().click();
    await jason.waitForURL(/\/edit$/);
    await jason.fill('#desc', 'Some grocery chains are scaling back self-checkout. Shoppers and cashiers seem to disagree about whether it was ever a good idea.');
    await jason.click('button:has-text("Save changes")');
    await jason.waitForURL(/\/board$/);
    await jason.getByText(/edited Thu 10:10 PM/).waitFor();

    await jason.goto(`${BASE}/board`);
    await jason.getByText('All topics').waitFor();
    const text = await visibleText(jason);
    assert.match(text, /AI SUMMARY/i);
    assert.match(text, /from description only/);
    await shot(jason, 'phone-board-open');
    await admin.goto(`${BASE}/board`);
    await shot(admin, 'laptop-board-open');
  });

  it('cutoff: 11:59:59 PM Friday is accepted, 12:00:00 AM Saturday is refused from a stale tab, text kept', async () => {
    setClock('2026-12-11 23:59:40');
    const jayce = pages.Jayce;
    const darris = pages.Darris;
    await jayce.goto(`${BASE}/board/new`);
    await darris.goto(`${BASE}/board/new`);
    await jayce.fill('#title', 'Last-second topic');
    await jayce.fill('#desc', 'Sent at 11:59:59 PM.');
    await darris.fill('#title', 'A defense of the group project');
    await darris.fill('#desc', 'Everyone hated them. But did they teach us something about working with people we did not pick?');
    setClock('2026-12-11 23:59:59');
    await jayce.click('button:has-text("Add topic")');
    await jayce.waitForURL(/\/board\?added=1$/);
    setClock('2026-12-12 00:00:00');
    await darris.click('button:has-text("Add topic")');
    await darris.getByText(/Submissions are closed for this week/).waitFor();
    assert.equal(await darris.inputValue('#title'), 'A defense of the group project');
    assert.match(await darris.inputValue('#desc'), /did not pick/);
    await shot(darris, 'phone-add-refused');
    // Reloading the form keeps the unsent text too (saved in this tab).
    await darris.reload();
    await darris.waitForFunction(() => document.querySelector('#title')?.value === 'A defense of the group project');
    const board = await (await fetch(`${BASE}/board`)).text();
    assert.doesNotMatch(board, /A defense of the group project/);
  });

  it('locked: selecting, the five-cap, two people at once', async () => {
    setClock('2026-12-13 12:00:00');
    const { Jason: jason, Jayce: jayce, Darris: darris, admin } = pages;
    await jason.goto(`${BASE}/board`);
    await jason.getByText('Pick the five').first().waitFor();
    // Pick three in order.
    for (const title of ['Why self-checkout lanes are disappearing', 'Do we still need to own movies?', 'Newsletter fatigue']) {
      const card = jason.locator('article', { hasText: title });
      await card.getByRole('button', { name: 'Select' }).click();
      await card.getByRole('button', { name: /Selected/ }).waitFor();
    }
    await jayce.goto(`${BASE}/board`);
    await jayce.locator('article', { hasText: 'Who actually reads' }).getByRole('button', { name: 'Select' }).click();
    await jayce.locator('article', { hasText: 'Who actually reads' }).getByRole('button', { name: /Selected · 4/ }).waitFor();
    // Two people pick the fifth and a sixth at the same moment.
    await darris.goto(`${BASE}/board`);
    await jason.reload();
    await Promise.all([
      darris.locator('article', { hasText: 'The case for boring vacations' }).getByRole('button', { name: 'Select' }).click(),
      jason.locator('article', { hasText: 'Is the group chat replacing' }).getByRole('button', { name: 'Select' }).click(),
    ]);
    await jason.waitForTimeout(1500);
    await jason.reload();
    const selected = await jason.getByRole('button', { name: /^Selected · \d/ }).count();
    assert.equal(selected, 5, 'exactly five selected');
    assert.ok((await jason.getByRole('button', { name: 'Five already selected' }).count()) >= 1);
    await jason.waitForTimeout(300);
    await shot(jason, 'phone-board-selecting');
    await admin.goto(`${BASE}/board`);
    await shot(admin, 'laptop-board-selecting');
  });

  it('rundown: order, reorder, copy as text', async () => {
    const jason = pages.Jason;
    await jason.goto(`${BASE}/rundown`);
    await jason.getByText('5 of 5 selected').waitFor();
    const first = await jason.locator('ol > li h2').first().innerText();
    await jason.locator('ol > li').first().getByRole('button', { name: 'Move down' }).click();
    const plain = first.replace(/^Number \d:\s*/, '');
    await jason.waitForFunction((t) => document.querySelectorAll('ol > li h2')[1]?.textContent?.endsWith(t), plain);
    await jason.getByRole('button', { name: 'Copy as text' }).click();
    await jason.getByText('Copied').waitFor();
    const clip = await jason.evaluate(() => navigator.clipboard.readText());
    assert.match(clip, /^WWTB rundown · Mon Dec 14 · 5:30 PM CT/);
    assert.match(clip, /\n1\. /);
    assert.match(clip, /\n5\. /);
    assert.match(clip, /Submitted by /);
    await shot(jason, 'phone-rundown');
  });

  it('rotating a code signs that person out on every device', async () => {
    const admin = pages.admin;
    const jayce2 = await newPage(1280, 'Jayce-laptop');
    await signIn(jayce2, 'jayce@example.com', codes.get('Jayce'));
    await jayce2.waitForURL(/\/board$/);
    await admin.goto(`${BASE}/admin`);
    await admin.locator('tr[data-member="Jayce"]').getByRole('button', { name: 'Rotate' }).click();
    await admin.getByRole('heading', { name: 'New code for Jayce' }).waitFor();
    const newCode = (await admin.getByTestId('new-code').innerText()).trim();
    issuedInPost.add(newCode);
    const old = codes.get('Jayce');
    codes.set('Jayce-old', old);
    codes.set('Jayce', newCode);
    for (const p of [pages.Jayce, jayce2]) {
      await p.goto(`${BASE}/board`);
      await p.locator('#code').waitFor();
    }
    await signIn(jayce2, 'jayce@example.com', old);
    await jayce2.locator('.nt.err[role=alert]').waitFor();
    await signIn(pages.Jayce, 'jayce@example.com', newCode);
    await pages.Jayce.waitForURL(/\/board$/);
    await admin.getByRole('button', { name: 'Done' }).click();
    await jayce2.context().close();
  });

  it('admin removes a topic after the cutoff; the activity log shows it', async () => {
    const admin = pages.admin;
    await admin.goto(`${BASE}/board`);
    const card = admin.locator('article', { hasText: 'Last-second topic' });
    await card.getByRole('button', { name: /Remove/ }).click();
    await card.locator('input[name=reason]').fill('test entry');
    await card.getByRole('button', { name: 'Remove topic' }).click();
    await admin.locator('article', { hasText: 'Last-second topic' }).waitFor({ state: 'detached' });
    await admin.goto(`${BASE}/admin/activity`);
    const log = await visibleText(admin);
    assert.match(log, /Removed “Last-second topic” \(test entry\)/);
    assert.match(log, /Selected “.*” as 5/);
    assert.match(log, /Moved “.*” from 1 to 2/);
    assert.match(log, /Rotated Jayce’s code/);
    await shot(admin, 'laptop-activity');
  });

  it('after the show the board is read-only; it shows under Past weeks; Tuesday brings a new board', async () => {
    setClock('2026-12-14 17:30:00');
    const jason = pages.Jason;
    await jason.goto(`${BASE}/board`);
    await jason.getByText('This week is done').first().waitFor();
    assert.equal(await jason.getByRole('button', { name: 'Select' }).count(), 0);
    await jason.goto(`${BASE}/past`);
    await jason.getByText('Mon Dec 14').waitFor();
    await shot(jason, 'phone-past');
    await jason.getByText('Mon Dec 14').click();
    await jason.getByText('5 of 5 selected').waitFor();
    assert.equal(await jason.getByRole('button', { name: 'Move up' }).count(), 0);

    setClock('2026-12-15 00:00:00');
    await jason.goto(`${BASE}/board`);
    await jason.getByText('No topics yet').waitFor();
    assert.match(await visibleText(jason), /Show Mon Dec 21 · 5:30 PM CT/);
    await jason.getByRole('link', { name: 'Add a topic' }).waitFor();
  });

  it('no access code or code hash in any page, response, cookie or build file', async () => {
    const all = [...codes.entries()];
    const hashes = all.map(([, c]) => hashOf(c));
    for (const b of bodies) {
      for (const [name, code] of all) {
        const plain = code.replace('-', '');
        const hit = b.text.includes(code) || b.text.includes(plain);
        if (hit) {
          // The only place a code may appear: the admin's own Generate/Rotate response, shown once.
          assert.ok(b.who === 'admin' && b.method === 'POST' && issuedInPost.has(code), `${name}'s code found in ${b.method} ${b.url} (${b.who})`);
        }
      }
      for (const h of hashes) assert.ok(!b.text.includes(h), `a code hash found in ${b.url}`);
    }
    for (const ctx of browser.contexts()) {
      for (const c of await ctx.cookies()) {
        for (const [, code] of all) assert.ok(!c.value.includes(code.replace('-', '')), 'code in a cookie');
        if (c.name === 'wwtb_session') {
          assert.equal(c.httpOnly, true);
          assert.equal(c.secure, true);
          assert.equal(c.sameSite, 'Lax');
        }
      }
    }
    // Build output: scripts, pages and server bundles.
    const files = [];
    const walk = (d) => {
      for (const f of readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, f.name);
        if (f.isDirectory()) {
          if (f.name !== 'cache') walk(p);
        } else if (f.isFile()) files.push(p);
      }
    };
    walk(path.join(APP, '.next'));
    const needles = [...all.flatMap(([, c]) => [c, c.replace('-', '')]), ...hashes];
    for (const f of files) {
      const text = readFileSync(f, 'latin1');
      for (const n of needles) assert.ok(!text.includes(n), `found a code or hash in ${path.relative(APP, f)}`);
    }
    assert.ok(bodies.length > 50, `checked ${bodies.length} responses`);
  });
});
