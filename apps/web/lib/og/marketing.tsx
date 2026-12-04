import { BRAND, LOGO, accentGradient, brandHue } from '@poddn/core';
import { ImageResponse } from 'next/og';
import { logoDataUri } from '@/lib/og/app-icon';

export const ogSize = { width: 1200, height: 630 };

/** Branded share card: eyebrow, two-part headline (second part in the accent gradient), domain. */
export function brandOg({ eyebrow, lines }: { eyebrow: string; lines: [string, string] }) {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 72, color: '#fff',
          background: `radial-gradient(circle at 15% 0%, hsl(${brandHue} 95% 55% / 0.32), transparent 55%), radial-gradient(circle at 100% 100%, hsl(${brandHue + 20} 90% 50% / 0.22), transparent 55%), #050505`,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 32, fontWeight: 800 }}>
          {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
          <img src={logoDataUri()} width={Math.round((56 * LOGO.width) / LOGO.height)} height={56} />
          <span>{BRAND.name}</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', fontSize: 26, fontWeight: 800, letterSpacing: 4, textTransform: 'uppercase', color: accentGradient[0] }}>{eyebrow}</div>
          <div style={{ display: 'flex', fontSize: 72, fontWeight: 800, lineHeight: 1.04, letterSpacing: -2.5 }}>{lines[0]}</div>
          <div
            style={{
              display: 'flex', fontSize: 72, fontWeight: 800, lineHeight: 1.04, letterSpacing: -2.5,
              backgroundImage: `linear-gradient(90deg, ${accentGradient[0]}, ${accentGradient[1]})`, backgroundClip: 'text', color: 'transparent',
            }}
          >
            {lines[1]}
          </div>
        </div>
        <div style={{ display: 'flex', fontSize: 26, opacity: 0.7 }}>{BRAND.webHost}</div>
      </div>
    ),
    ogSize,
  );
}
