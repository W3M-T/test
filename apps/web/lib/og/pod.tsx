import { BRAND, LOGO, accentGradient } from '@poddn/core';
import { ImageResponse } from 'next/og';
import { logoDataUri } from '@/lib/og/app-icon';
import { OG_SAFE_WIDTH, OG_SIZE, ogBackground, podTitleBalanced, podTitleSize, sampleBars } from '@/lib/og/layout';

const BARS = 28;

/**
 * A pod's share card: logo, then who said it, the title and its waveform on a glass card, all
 * centred in the middle column so a square crop (lib/og/layout.ts) cuts nothing off.
 */
export function podOg({ title, meta, waveform, hue }: { title: string; meta: string; waveform?: readonly number[] | null; hue: number }) {
  const quoted = `“${title}”`;
  const titleSize = podTitleSize(quoted);
  const bars = sampleBars(waveform?.length ? waveform : Array.from({ length: BARS }, (_, i) => 0.3 + 0.6 * Math.abs(Math.sin(i * 0.7))), BARS);
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', padding: '44px 0', color: '#fff',
        background: ogBackground(hue, (hue + 50) % 360) }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 30, fontWeight: 800 }}>
          {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
          <img src={logoDataUri()} width={Math.round((52 * LOGO.width) / LOGO.height)} height={52} />
          <span>{BRAND.name}</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20, width: OG_SAFE_WIDTH + 24, padding: 36, borderRadius: 36, background: 'rgba(255,255,255,0.07)', border: '2px solid rgba(255,255,255,0.15)' }}>
          <div style={{ display: 'flex', justifyContent: 'center', textAlign: 'center', textWrap: 'balance', fontSize: 24, opacity: 0.75 }}>{meta}</div>
          <div style={{ display: 'block', lineClamp: 4, textAlign: 'center', textWrap: podTitleBalanced(quoted) ? 'balance' : 'wrap', fontSize: titleSize, fontWeight: 800, lineHeight: 1.16, letterSpacing: -titleSize / 40 }}>{quoted}</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, height: 56 }}>
            {bars.map((p, i) => (
              <div key={i} style={{ width: 12, height: Math.max(8, Math.min(1, p) * 56), borderRadius: 6, background: i < Math.round(BARS * 0.38) ? accentGradient[0] : 'rgba(255,255,255,0.35)' }} />
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', fontSize: 24, opacity: 0.7 }}>{BRAND.webHost}</div>
      </div>
    ),
    OG_SIZE,
  );
}
