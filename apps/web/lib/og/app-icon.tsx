import { ImageResponse } from 'next/og';

/** PNG app icon (PWA, Apple touch icon, Alexa AudioPlayer art). */
export function appIcon(px: number) {
  const bar = (h: number) => ({ width: px * 0.07, height: px * h, borderRadius: px, background: '#fff' });
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#050505' }}>
        <div style={{ width: px * 0.82, height: px * 0.82, borderRadius: px, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: px * 0.04, background: 'linear-gradient(135deg, #FF7A8F, #FF2D6F)' }}>
          <div style={bar(0.16)} />
          <div style={bar(0.34)} />
          <div style={bar(0.5)} />
          <div style={bar(0.31)} />
          <div style={bar(0.13)} />
        </div>
      </div>
    ),
    { width: px, height: px },
  );
}
