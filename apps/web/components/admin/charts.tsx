'use client';
/**
 * Small, dependency-free charts for the admin dashboard.
 *
 * Colors were checked with the dataviz validator against the card surface (#131316, dark):
 * series 1 #338ced + series 2 #e76624 pass every categorical check (CVD ΔE 27.5, contrast ≥ 3:1);
 * the retention ramp #1757ac → #84b9f3 passes the ordinal checks. The brand cyan failed the
 * lightness band, so it isn't used for data. Marks: columns ≤ 24px, 4px rounded top, square at
 * the baseline, 2px surface gap between stacked parts, hairline solid grid. Every chart has a
 * hover/keyboard tooltip and a table view, so no value is reachable only by hovering.
 */
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import { compact, dayLabel, type Delta, niceTicks, pct } from '@/lib/admin/format';

export const SERIES_COLORS = ['#338ced', '#e76624'] as const;
export const RAMP = ['#1757ac', '#2370cd', '#519ced', '#84b9f3'] as const;
const GRID = '#303030';
const AXIS = '#474747';

function useWidth<T extends HTMLElement>(fallback = 600): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    setW(Math.floor(el.getBoundingClientRect().width));
    const ro = new ResizeObserver((entries) => setW(Math.floor(entries[0]?.contentRect.width ?? 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w || fallback];
}

/** Path for a column with a rounded top and a square base. */
function colPath(x: number, y: number, w: number, h: number, round: boolean): string {
  const r = round ? Math.min(4, w / 2, h) : 0;
  return `M${x},${y + h}V${y + r}${r ? `Q${x},${y} ${x + r},${y}` : ''}H${x + w - r}${r ? `Q${x + w},${y} ${x + w},${y + r}` : ''}V${y + h}Z`;
}

// ------------------------------------------------------------------ card with chart/table toggle
export function ChartCard({ title, figure, note, legend, table, children, className = '' }: {
  title: string; figure?: string; note?: ReactNode; legend?: { label: string; color: string }[];
  table?: { head: string[]; rows: (string | number)[][] }; children: ReactNode; className?: string;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className={`adm-card ${className}`}>
      <header className="adm-card-head">
        <div>
          <h3>{title}</h3>
          {figure !== undefined && <b className="adm-card-figure">{figure}</b>}
        </div>
        {table && (
          <button type="button" className="adm-link" aria-pressed={asTable} onClick={() => setAsTable((v) => !v)}>
            {asTable ? 'Chart' : 'Table'}
          </button>
        )}
      </header>
      {legend && legend.length > 1 && !asTable && (
        <ul className="adm-legend" aria-label="Legend">
          {legend.map((l) => <li key={l.label}><i style={{ background: l.color }} />{l.label}</li>)}
        </ul>
      )}
      {asTable && table ? <DataTable head={table.head} rows={table.rows} /> : children}
      {note && <p className="adm-note">{note}</p>}
    </section>
  );
}

export function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="adm-table-wrap adm-table-scroll">
      <table className="adm-table">
        <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={head.length} className="faint">Nothing yet.</td></tr>}
          {rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={typeof c === 'number' ? 'num' : undefined}>{typeof c === 'number' ? c.toLocaleString('en-US') : c}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

// ------------------------------------------------------------------ columns (one or two stacked series)
export interface ColumnSeries { label: string; values: number[] }

export function Columns({ days, series, height = 150, label, fmt = compact }: {
  days: string[]; series: ColumnSeries[]; height?: number; label: string; fmt?: (n: number) => string;
}) {
  const [ref, W] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const n = days.length;
  const totals = days.map((_, i) => series.reduce((s, x) => s + (x.values[i] ?? 0), 0));
  const ticks = niceTicks(Math.max(0, ...totals));
  const top = ticks[ticks.length - 1] || 1;
  const padL = 34, padR = 6, padT = 8, padB = 22;
  const plotW = Math.max(10, W - padL - padR);
  const plotH = height - padT - padB;
  const band = plotW / Math.max(1, n);
  const barW = Math.max(1, Math.min(24, band - 2));
  const y = (v: number) => padT + plotH - (v / top) * plotH;
  const xLabels = n ? [...new Set([0, Math.floor((n - 1) / 2), n - 1])] : [];

  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (!n) return;
    const k = e.key;
    if (k === 'ArrowRight') setActive((a) => Math.min(n - 1, (a ?? -1) + 1));
    else if (k === 'ArrowLeft') setActive((a) => Math.max(0, (a ?? n) - 1));
    else if (k === 'Home') setActive(0);
    else if (k === 'End') setActive(n - 1);
    else return;
    e.preventDefault();
  };

  const tipLeft = active === null ? 0 : Math.min(Math.max(padL + active * band + band / 2, 70), W - 70);

  return (
    <div className="adm-chart" ref={ref}>
      <svg width={W} height={height} role="img" tabIndex={0} aria-label={`${label}. Use the arrow keys to read each day.`}
        onKeyDown={onKey} onFocus={() => setActive((a) => a ?? (n ? n - 1 : null))} onBlur={() => setActive(null)}
        onPointerLeave={(e) => { if (e.pointerType !== 'touch') setActive(null); }}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke={t === 0 ? AXIS : GRID} strokeWidth={1} shapeRendering="crispEdges" />
            <text x={padL - 6} y={y(t)} dy="0.32em" textAnchor="end" className="adm-tick">{compact(t)}</text>
          </g>
        ))}
        {active !== null && <rect x={padL + active * band} y={padT} width={band} height={plotH} fill="rgba(255,255,255,0.06)" />}
        {days.map((d, i) => {
          const x = padL + i * band + (band - barW) / 2;
          let base = y(0);
          const topIdx = series.reduce((t, s, k) => ((s.values[i] ?? 0) > 0 ? k : t), -1);
          return (
            <g key={d}>
              {series.map((s, k) => {
                const v = s.values[i] ?? 0;
                if (v <= 0) return null;
                const gap = base < y(0) ? 2 : 0;
                const h = Math.max(1, (v / top) * plotH - gap);
                const yTop = base - gap - h;
                const p = colPath(x, yTop, barW, h, k === topIdx);
                base = yTop;
                return <path key={k} d={p} fill={SERIES_COLORS[k % SERIES_COLORS.length]} />;
              })}
            </g>
          );
        })}
        {xLabels.map((i) => (
          <text key={i} x={padL + i * band + band / 2} y={height - 6} className="adm-tick"
            textAnchor={i === 0 && n > 1 ? 'start' : i === n - 1 && n > 1 ? 'end' : 'middle'}>{dayLabel(days[i]!)}</text>
        ))}
        {days.map((d, i) => (
          <rect key={d} x={padL + i * band} y={padT} width={band} height={plotH + 4} fill="transparent" onPointerEnter={() => setActive(i)} onPointerDown={() => setActive(i)} />
        ))}
      </svg>
      {active !== null && days[active] && (
        <div className="adm-tip" style={{ left: tipLeft }} role="status">
          <span className="adm-tip-date">{dayLabel(days[active]!)}</span>
          {series.map((s, k) => (
            <span key={s.label} className="adm-tip-row"><i style={{ background: SERIES_COLORS[k % SERIES_COLORS.length] }} /><b>{fmt(s.values[active] ?? 0)}</b> {s.label}</span>
          ))}
          {series.length > 1 && <span className="adm-tip-row total"><b>{fmt(totals[active] ?? 0)}</b> total</span>}
        </div>
      )}
    </div>
  );
}

/** Day × series rows for a ChartCard table, newest first. */
export function seriesTable(days: string[], series: ColumnSeries[]) {
  return {
    head: ['Day', ...series.map((s) => s.label), ...(series.length > 1 ? ['Total'] : [])],
    rows: days.map((d, i) => {
      const vals = series.map((s) => s.values[i] ?? 0);
      return [dayLabel(d), ...vals, ...(series.length > 1 ? [vals.reduce((a, b) => a + b, 0)] : [])];
    }).reverse(),
  };
}

// ------------------------------------------------------------------ ranked horizontal bars (one series)
export interface BarRow { key: string; label: string; n: number; tip?: string }

export function HBars({ rows, label, fmt, max, empty = 'Nothing yet in this period.' }: {
  rows: BarRow[]; label: string; fmt?: (r: BarRow) => string; max?: number; empty?: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  if (!rows.length) return <p className="adm-empty">{empty}</p>;
  const top = max ?? Math.max(1, ...rows.map((r) => r.n));
  const show = fmt ?? ((r: BarRow) => compact(r.n));
  return (
    <ul className="adm-hbars" aria-label={label}>
      {rows.map((r, i) => (
        <li key={r.key} tabIndex={0} aria-label={`${r.label}: ${show(r)}${r.tip ? `. ${r.tip}` : ''}`}
          onPointerEnter={() => setActive(i)} onPointerLeave={(e) => { if (e.pointerType !== 'touch') setActive(null); }} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
          className={active === i ? 'on' : undefined}>
          <span className="adm-hbar-label">{r.label}</span>
          <span className="adm-hbar-track">
            <i style={{ width: r.n > 0 ? `max(2px, calc((100% - 64px) * ${Math.min(1, r.n / top)}))` : 0 }} />
            <b>{show(r)}</b>
          </span>
          {active === i && r.tip && <span className="adm-hbar-tip" role="status">{r.tip}</span>}
        </li>
      ))}
    </ul>
  );
}

// ------------------------------------------------------------------ retention grid
export function rampIndex(share: number): number {
  if (share <= 0) return -1;
  return Math.min(3, Math.ceil(share * 4) - 1);
}

export function CohortGrid({ cohorts, weekLabel }: { cohorts: { week: string; size: number; retained: (number | null)[] }[]; weekLabel: (w: string) => string }) {
  const weeks = Math.max(0, ...cohorts.map((c) => c.retained.length));
  return (
    <>
      <div className="adm-table-wrap adm-table-scroll">
        <table className="adm-table adm-cohorts">
          <thead>
            <tr><th scope="col">Signed up</th><th scope="col" className="num">People</th>
              {Array.from({ length: weeks }, (_, k) => <th key={k} scope="col" className="num">Week {k + 1}</th>)}</tr>
          </thead>
          <tbody>
            {[...cohorts].reverse().map((c) => (
              <tr key={c.week}>
                <th scope="row">{weekLabel(c.week)}</th>
                <td className="num">{c.size}</td>
                {c.retained.map((v, k) => {
                  if (v === null) return <td key={k} aria-label="Not yet" />;
                  if (!c.size) return <td key={k} className="faint num">—</td>;
                  const share = v / c.size;
                  const idx = rampIndex(share);
                  const style = idx < 0 ? undefined : { background: RAMP[idx], color: idx >= 2 ? '#0b0b0b' : '#fff' };
                  return (
                    <td key={k} className={`num adm-cell${idx < 0 ? ' faint' : ''}`} style={style}
                      title={`${v} of ${c.size} came back in week ${k + 1} (${pct(v, c.size)})`}>{pct(v, c.size)}</td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="adm-scale" aria-label="Color scale">
        <span>Share active again:</span>
        {['1–25%', '26–50%', '51–75%', '76–100%'].map((t, i) => <span key={t}><i style={{ background: RAMP[i] }} />{t}</span>)}
      </p>
    </>
  );
}

// ------------------------------------------------------------------ figures
export function StatTile({ label, value, delta, sub, hero = false }: { label: string; value: string; delta?: Delta; sub?: ReactNode; hero?: boolean }) {
  return (
    <div className={`adm-stat${hero ? ' hero' : ''}`}>
      <span className="adm-stat-label">{label}</span>
      <b className="adm-stat-value">{value}</b>
      {delta && (
        <span className={`adm-delta ${delta.dir}`}>
          <span aria-hidden="true">{delta.dir === 'up' ? '▲' : delta.dir === 'down' ? '▼' : '–'}</span> {delta.text} <span className="faint">{delta.label}</span>
        </span>
      )}
      {sub && <span className="adm-stat-sub">{sub}</span>}
    </div>
  );
}

export type Tone = 'good' | 'warning' | 'critical';
const TONE: Record<Tone, { icon: string; word: string }> = {
  good: { icon: '✓', word: 'OK' }, warning: { icon: '!', word: 'Check' }, critical: { icon: '✕', word: 'Act now' },
};

export function StatusTile({ label, value, tone, note }: { label: string; value: string; tone: Tone; note?: ReactNode }) {
  return (
    <div className={`adm-status ${tone}`}>
      <span className="adm-status-badge"><i aria-hidden="true">{TONE[tone].icon}</i>{TONE[tone].word}</span>
      <span className="adm-stat-label">{label}</span>
      <b className="adm-stat-value">{value}</b>
      {note && <span className="adm-stat-sub">{note}</span>}
    </div>
  );
}
