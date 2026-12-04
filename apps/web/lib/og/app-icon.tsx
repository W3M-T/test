import { logoSvg } from '@poddn/core';
import { ImageResponse } from 'next/og';

/** The mark as an <img> source, for Satori (next/og) which renders SVG through resvg. */
export function logoDataUri(opts?: Parameters<typeof logoSvg>[0]): string {
  return `data:image/svg+xml;base64,${btoa(logoSvg(opts))}`;
}

/** PNG app icon (PWA, Apple touch icon, Alexa AudioPlayer art): the mark on a full-bleed black square. */
export function appIcon(px: number) {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: '#050505' }}>
        {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
        <img src={logoDataUri({ canvas: px, scale: 0.62, background: '#050505' })} width={px} height={px} />
      </div>
    ),
    { width: px, height: px },
  );
}
