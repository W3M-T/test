import { BRAND, LOGO, accentGradient, brandHue } from '@poddn/core';
import { ImageResponse } from 'next/og';
import { logoDataUri } from '@/lib/og/app-icon';
import { OG_SAFE_WIDTH, OG_SIZE, headlineSize, ogBackground } from '@/lib/og/layout';

export const ogSize = OG_SIZE;

/**
 * Branded share card: logo, eyebrow, two-part headline (second part in the accent gradient), domain.
 * Everything is centred in the middle column, so a square crop (lib/og/layout.ts) cuts nothing off.
 */
export function brandOg({ eyebrow, lines }: { eyebrow: string; lines: [string, string] }) {
  const fontSize = headlineSize(lines);
  const headline = { display: 'flex', justifyContent: 'center', textAlign: 'center', textWrap: 'balance', fontSize, fontWeight: 800, lineHeight: 1.08, letterSpacing: -fontSize / 30 } as const;
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', padding: '60px 0', color: '#fff',
          background: ogBackground(brandHue, brandHue + 20),
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 32, fontWeight: 800 }}>
          {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
          <img src={logoDataUri()} width={Math.round((56 * LOGO.width) / LOGO.height)} height={56} />
          <span>{BRAND.name}</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16, width: OG_SAFE_WIDTH }}>
          <div style={{ display: 'flex', justifyContent: 'center', textAlign: 'center', fontSize: 23, fontWeight: 800, letterSpacing: 3, textTransform: 'uppercase', color: accentGradient[0] }}>{eyebrow}</div>
          <div style={headline}>{lines[0]}</div>
          <div style={{ ...headline, backgroundImage: `linear-gradient(90deg, ${accentGradient[0]}, ${accentGradient[1]})`, backgroundClip: 'text', color: 'transparent' }}>
            {lines[1]}
          </div>
        </div>
        <div style={{ display: 'flex', fontSize: 26, opacity: 0.7 }}>{BRAND.webHost}</div>
      </div>
    ),
    ogSize,
  );
}
