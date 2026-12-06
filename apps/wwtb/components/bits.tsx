import { Lock } from './icons';

export function avatarBackground(hue: number | null | undefined, muted = false): string {
  if (hue === null || hue === undefined || muted) return 'rgba(255,255,255,.14)';
  return `linear-gradient(135deg,hsl(${hue} 62% 31%),hsl(${(hue + 18) % 360} 66% 22%))`;
}

export function Avatar({ name, hue, size, muted }: { name: string; hue: number | null; size: number; muted?: boolean }) {
  const font = Math.round(size * 0.4);
  return (
    <span className="av" style={{ width: size, height: size, fontSize: font, background: avatarBackground(hue, muted) }} aria-hidden="true">
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}

export function StatusPill({ status }: { status: 'open' | 'locked' | 'archived' }) {
  if (status === 'open') {
    return (
      <span className="pill">
        <span className="dot" style={{ background: '#3ddc97', boxShadow: '0 0 0 4px rgba(61,220,151,.2)' }} />
        Open
      </span>
    );
  }
  if (status === 'locked') {
    return (
      <span className="pill" style={{ background: 'rgba(255,193,69,.12)', borderColor: 'rgba(255,193,69,.35)', color: '#ffe3a3' }}>
        <span style={{ display: 'inline-flex', color: '#ffc145' }}>
          <Lock />
        </span>
        Locked
      </span>
    );
  }
  return (
    <span className="pill">
      <span className="dot" style={{ background: 'rgba(255,255,255,.5)' }} />
      Archived
    </span>
  );
}

export function Segments({ filled, total = 5 }: { filled: number; total?: number }) {
  return (
    <div className="seg" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className={i < filled ? 'f' : undefined} />
      ))}
    </div>
  );
}
