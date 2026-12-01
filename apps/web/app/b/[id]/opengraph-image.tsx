import { BRAND, formatDuration, getTopic } from '@poddn/core';
import { ImageResponse } from 'next/og';
import { getReadStore } from '@/lib/store';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';
export const alt = `A blurb on ${BRAND.name}`;

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await getReadStore().blurb(id).catch(() => null);
  const hue = getTopic(b?.topic)?.hue ?? 330;
  const title = b?.title ?? BRAND.tagline;
  const who = b?.author.display_name ?? BRAND.name;
  const meta = [who, b?.topic ? getTopic(b.topic)?.name : null, b ? formatDuration(b.duration_ms) : null].filter(Boolean).join(' · ');
  const bars = (b?.waveform?.length ? b.waveform : Array.from({ length: 48 }, (_, i) => 0.3 + 0.6 * Math.abs(Math.sin(i * 0.7)))).slice(0, 48);
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 64, color: '#fff',
        background: `radial-gradient(circle at 20% 10%, hsl(${hue} 90% 55% / 0.65), transparent 55%), radial-gradient(circle at 90% 90%, hsl(${(hue + 50) % 360} 85% 50% / 0.55), transparent 55%), #0D0623` }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 30, fontWeight: 800 }}>
          <div style={{ display: 'flex', width: 52, height: 52, borderRadius: 26, background: 'linear-gradient(135deg, #FF7A8F, #FF2D6F)' }} />
          <span>{BRAND.name}</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24, padding: 44, borderRadius: 36, background: 'rgba(255,255,255,0.10)', border: '2px solid rgba(255,255,255,0.18)' }}>
          <div style={{ display: 'flex', fontSize: 28, opacity: 0.75 }}>{meta}</div>
          <div style={{ display: 'flex', fontSize: 56, fontWeight: 800, lineHeight: 1.1, letterSpacing: -1.5 }}>{`“${title}”`}</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, height: 60 }}>
            {bars.map((p, i) => (
              <div key={i} style={{ width: 12, height: Math.max(8, p * 60), borderRadius: 6, background: i < 18 ? '#FF4F86' : 'rgba(255,255,255,0.35)' }} />
            ))}
          </div>
        </div>
      </div>
    ),
    size,
  );
}
