/**
 * Chart kit (dashboard + reports). Follows one set of rules everywhere:
 *  - marks are thin: columns <= 24px, 4px rounded data-end and square on the baseline, lines 2px, end-dots r=4 with a 2px surface ring;
 *  - grid + axes are hairline, solid and recessive; text uses the text inks, never the series colour;
 *  - every mark answers hover AND keyboard focus with one HTML tooltip (value first, label second);
 *  - values are never only in a tooltip: a few direct labels + a table view carry them too.
 *  - charts measure their box and draw at its real width, so axis text stays 11px on phones and desktops alike.
 * Payment colours are the theme tokens the Bills page uses (ok / info / soil-400), so Cash, UPI and Pay later read the same everywhere.
 */
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { rs, rsK } from '@/lib/format';

/* ---------------- tokens ---------------- */
export const CHART = {
  series: '#187A53',      // single-series hue (brand forest, sequential)
  accent: '#88BB55',      // "current period" accent (today, this month)
  muted: '#9DB3A6',       // de-emphasis (sparkline history)
  wash: '#187A53',        // area fill, used at 10%
  grid: '#EDF2EA',        // hairline grid (= line-soft)
  axis: '#C5D1C3',        // baseline
  surface: '#FFFFFF',
};
/** Payment methods: fixed order + validated colours (Cash, UPI, Pay later). Always shown with a name + value. */
export const PAY_COLORS = { Cash: '#1E7F4F', UPI: '#2563B8', 'Pay later': '#9A5B2E' } as const;   // --color-ok, --color-info, --color-later (validated: chroma, CVD, contrast all pass)
/** Text that sits INSIDE a coloured block: white or near-black by the fill's luminance. */
const INK_ON: Record<string, string> = { '#1E7F4F': '#FFFFFF', '#2563B8': '#FFFFFF', '#9A5B2E': '#FFFFFF' };

/** Width of the chart's box in CSS px (falls back to `fallback` until measured), so the SVG draws 1:1 and text keeps its size. */
function useBoxWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => { const cw = Math.round(e.contentRect.width); if (cw > 0) setW(cw); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export interface Point { k: string | number; t: number; n: number }

/** Clean y-axis: 4 steps of a round number. */
function niceScale(max: number) {
  const mx = Math.max(1, max);
  const mag = Math.pow(10, Math.floor(Math.log10(mx / 4)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(v => v * 4 >= mx) || mx / 4;
  return { step, top: step * 4 };
}

/* ---------------- tooltip ---------------- */
interface Tip { x: number; y: number; value: ReactNode; label: ReactNode; sub?: ReactNode; color?: string }
/** One tooltip per chart, positioned in % of the chart box (no measuring). Value is the strong element. */
export function Tooltip({ tip, w, h }: { tip: Tip | null; w: number; h: number }) {
  if (!tip) return null;
  const fx = tip.x / w, fy = tip.y / h;
  const shift = fx < 0.14 ? '0%' : fx > 0.86 ? '-100%' : '-50%';
  return (
    <div role="status" aria-live="polite"
      className="chart-tip pointer-events-none absolute z-10 min-w-[96px] whitespace-nowrap rounded-xl border border-line bg-surface px-3 py-2 text-left shadow-[0_10px_30px_rgba(18,38,29,.16)]"
      style={{ left: `${fx * 100}%`, top: `${fy * 100}%`, transform: `translate(${shift}, calc(-100% - 10px))` }}>
      <div className="text-[15px] font-extrabold leading-tight text-ink">{tip.value}</div>
      <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-ink-3">
        {tip.color && <i aria-hidden className="inline-block h-0.5 w-3 rounded-full" style={{ background: tip.color }} />}
        {tip.label}
      </div>
      {tip.sub && <div className="text-[11.5px] text-ink-3">{tip.sub}</div>}
    </div>
  );
}

/* ---------------- column chart (one series over time) ---------------- */
/** Column path: square on the baseline, 4px rounded data-end. */
function columnPath(x: number, y: number, w: number, base: number, r = 4) {
  const h = base - y;
  if (h <= 0) return '';
  const rr = Math.min(r, h, w / 2);
  return `M${x} ${base}V${y + rr}Q${x} ${y} ${x + rr} ${y}H${x + w - rr}Q${x + w} ${y} ${x + w} ${y + rr}V${base}Z`;
}

/**
 * Columns for one measure over time (daily sales). `highlight` = the current period, drawn in the accent.
 * Direct labels only on the highest column and the highlighted one; every column has a hover/focus tooltip.
 */
export function ColumnChart({ points, label, tick, highlight, height = 240, width = 680, unit = 'bill', measure = 'money' }: {
  points: Point[]; label: (p: Point) => string; tick: (p: Point, i: number) => string; highlight?: string | number; height?: number;
  /** drawing width before the box is measured (the chart then follows its box) */
  width?: number; unit?: string;
  /** 'money' plots p.t in rupees; 'count' plots p.n (bills) as plain numbers */
  measure?: 'money' | 'count';
}) {
  const val = (p: Point) => (measure === 'count' ? p.n : p.t);
  const full = (v: number) => (measure === 'count' ? `${v} ${unit}${v === 1 ? '' : 's'}` : rs(v));
  const short = (v: number) => (measure === 'count' ? String(Math.round(v)) : rsK(v));
  const [box, W] = useBoxWidth(width);
  const H = height, L = measure === 'count' ? 28 : 46, R = 8, T = 26, B = 28, n = points.length;
  const { step: rawStep, top: rawTop } = niceScale(Math.max(...points.map(val)));
  const step = measure === 'count' ? Math.max(1, Math.ceil(rawStep)) : rawStep, top = measure === 'count' ? step * 4 : rawTop;
  const slot = (W - L - R) / Math.max(1, n), bw = Math.min(24, slot * 0.6);
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const base = y(0);
  const maxI = points.reduce((a, p, i) => (val(p) > val(points[a]) ? i : a), 0);
  const [tip, setTip] = useState<Tip | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const show = (i: number) => {
    const p = points[i];
    setHover(i);
    setTip({ x: L + i * slot + slot / 2, y: Math.min(y(val(p)), base - 4), value: full(val(p)), label: label(p), sub: measure === 'money' ? `${p.n} ${unit}${p.n === 1 ? '' : 's'}` : p.t ? rs(p.t) : undefined, color: p.k === highlight ? CHART.accent : CHART.series });
  };
  const hide = () => { setHover(null); setTip(null); };
  return (
    <div ref={box} className="relative" onPointerLeave={hide}>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full overflow-visible" role="group" aria-label={`Column chart, ${n} periods, highest ${full(points[maxI] ? val(points[maxI]) : 0)}`}>
        {[0, 1, 2, 3, 4].map(i => (
          <g key={i}>
            <line x1={L} x2={W - R} y1={y(step * i)} y2={y(step * i)} stroke={i ? CHART.grid : CHART.axis} strokeWidth="1" shapeRendering="crispEdges" />
            <text x={L - 10} y={y(step * i) + 4} textAnchor="end" className="fill-ink-3 text-[11px] tnum">{short(step * i)}</text>
          </g>
        ))}
        {points.map((p, i) => {
          const v = val(p), x = L + i * slot + (slot - bw) / 2, yt = y(v), hl = p.k === highlight, on = hover === i;
          const labelled = v > 0 && (i === maxI || hl);
          return (
            <g key={String(p.k)} tabIndex={0} role="img" aria-label={`${label(p)}: ${full(v)}${measure === 'money' ? `, ${p.n} ${unit}${p.n === 1 ? '' : 's'}` : ''}`}
              className="cursor-pointer outline-none [&:focus-visible>rect:first-child]:stroke-brand-500" onPointerEnter={() => show(i)} onFocus={() => show(i)} onBlur={hide}>
              <rect x={L + i * slot + 1} y={T - 6} width={slot - 2} height={base - T + 6} rx={6} fill={on ? 'rgba(24,122,83,.06)' : 'transparent'} stroke="transparent" strokeWidth="2" />
              {v > 0
                ? <path d={columnPath(x, Math.min(yt, base - 2), bw, base)} fill={hl ? CHART.accent : CHART.series} opacity={hover !== null && !on ? 0.45 : 1}
                    style={{ transformBox: 'fill-box', transformOrigin: 'bottom', transform: on ? 'scale(1.12, 1.04)' : 'none', transition: 'transform .2s cubic-bezier(.2,.8,.2,1), opacity .15s', filter: on ? 'brightness(1.1)' : undefined }} />
                : <rect x={x} y={base - 1.5} width={bw} height={1.5} fill={CHART.axis} />}
              {labelled && !on && <text x={x + bw / 2} y={yt - 7} textAnchor="middle" className="fill-ink-2 text-[11px] font-semibold tnum">{short(v)}</text>}
              <text x={x + bw / 2} y={H - 8} textAnchor="middle" className={cn('text-[11px] tnum', hl ? 'fill-ink font-bold' : 'fill-ink-3')}>{tick(p, i)}</text>
            </g>
          );
        })}
      </svg>
      <Tooltip tip={tip} w={W} h={H} />
    </div>
  );
}

/* ---------------- trend (line + wash) with crosshair ---------------- */
/** One series over time: 2px line, 10% wash, crosshair snapping to the nearest point (pointer + arrow keys), value label at the end. */
export function TrendChart({ points, label, height = 230, mark = 'last' }: {
  points: Point[]; label: (p: Point, full?: boolean) => string; height?: number;
  /** which point gets the dot + direct label when nothing is hovered: the latest one, or the highest one (e.g. busiest hour) */
  mark?: 'last' | 'peak';
}) {
  const [box, W] = useBoxWidth(680);
  const H = height, L = 46, R = 14, T = 22, B = 28, n = points.length;
  const { step, top } = niceScale(Math.max(...points.map(p => p.t)));
  const x = (i: number) => L + (n === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1));
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const pts = points.map((p, i) => [x(i), y(p.t)] as const);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const area = n ? `${line}L${pts[n - 1][0].toFixed(1)} ${y(0)}L${pts[0][0].toFixed(1)} ${y(0)}Z` : '';
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.min(8, Math.floor((W - L - R) / 56)))));   // ~56px per date label
  const [i, setI] = useState<number | null>(null);
  const gid = useId().replace(/:/g, '');

  const pick = (e: PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setI(Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1)))));
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setI(c => Math.max(0, Math.min(n - 1, (c ?? n - 1) + (e.key === 'ArrowRight' ? 1 : -1))));
    }
  };
  const cur = i === null ? null : points[i];
  // the labelled point: the latest one, or the highest one ('peak')
  const mi = mark === 'peak' ? points.reduce((b, p, k) => (p.t > points[b].t ? k : b), 0) : n - 1;
  const last = points[mi];
  const anchor = mi > n / 2 ? 'end' : 'start';
  return (
    <div ref={box} className="relative" onPointerLeave={() => setI(null)}>
      <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full overflow-visible outline-none focus-visible:[&>rect:last-child]:stroke-brand-400"
        role="group" tabIndex={0} aria-label="Sales trend. Use the left and right arrow keys to read each point." onKeyDown={key} onFocus={() => setI(c => c ?? n - 1)} onBlur={() => setI(null)}>
        <defs>
          <linearGradient id={`wash-${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={CHART.wash} stopOpacity=".12" /><stop offset="1" stopColor={CHART.wash} stopOpacity=".02" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3, 4].map(k => (
          <g key={k}>
            <line x1={L} x2={W - R} y1={y(step * k)} y2={y(step * k)} stroke={k ? CHART.grid : CHART.axis} strokeWidth="1" shapeRendering="crispEdges" />
            <text x={L - 10} y={y(step * k) + 4} textAnchor="end" className="fill-ink-3 text-[11px] tnum">{rsK(step * k)}</text>
          </g>
        ))}
        {points.map((p, k) => (k % every === 0 || k === n - 1) && !(k === n - 1 && k % every && k % every < every / 2)
          ? <text key={k} x={x(k)} y={H - 8} textAnchor="middle" className="fill-ink-3 text-[11px] tnum">{label(p)}</text> : null)}
        {n > 0 && <path d={area} fill={`url(#wash-${gid})`} />}
        {n > 0 && <path d={line} fill="none" stroke={CHART.series} strokeWidth={i === null ? 2 : 2.5} strokeLinejoin="round" strokeLinecap="round" style={{ transition: 'stroke-width .2s' }} />}
        {cur && i !== null && (
          <g aria-hidden>
            <line x1={0} x2={0} y1={T - 6} y2={y(0)} stroke={CHART.series} strokeOpacity=".35" strokeWidth="1" strokeDasharray="3 3"
              style={{ transform: `translateX(${x(i)}px)`, transition: 'transform .15s ease-out' }} />
            <g style={{ transform: `translate(${x(i)}px, ${y(cur.t)}px)`, transition: 'transform .15s ease-out' }}>
              <circle r="5" fill={CHART.series} className="pt-ring" />
              <circle r="5.5" fill={CHART.series} stroke={CHART.surface} strokeWidth="2" />
            </g>
          </g>
        )}
        {last && i === null && (
          <g aria-hidden>
            <circle cx={x(mi)} cy={y(last.t)} r="5" fill={CHART.series} stroke={CHART.surface} strokeWidth="2" />
            <text x={x(mi) + (anchor === 'end' ? -8 : 8)} y={y(last.t) - 10} textAnchor={anchor} className="fill-ink text-[11.5px] font-bold tnum">
              {mark === 'peak' ? `${rsK(last.t)} · ${label(last)}` : rsK(last.t)}
            </text>
          </g>
        )}
        <rect x={L} y={0} width={W - L - R} height={H} fill="transparent" stroke="transparent" strokeWidth="2" rx="8" onPointerMove={pick} onPointerDown={pick} />
      </svg>
      <Tooltip tip={cur && i !== null ? { x: x(i), y: y(cur.t), value: rs(cur.t), label: label(cur, true), sub: `${cur.n} bill${cur.n === 1 ? '' : 's'}`, color: CHART.series } : null} w={W} h={H} />
    </div>
  );
}

/* ---------------- segmented bar (one whole, split into parts) ---------------- */
export interface Part { name: string; value: number; color: string; note?: string }
/**
 * Tall segmented bar (28px): parts proportional to their value with a 2px surface gap, 4px corners,
 * the share printed inside only when it fits; a legend underneath names every part in block order with its amount.
 */
export function SegmentedBar({ parts, total: totalIn, legend = true }: { parts: Part[]; total?: number; legend?: boolean }) {
  const total = totalIn ?? parts.reduce((a, p) => a + p.value, 0);
  const shown = parts.filter(p => p.value > 0);
  const [tip, setTip] = useState<{ p: Part; at: number } | null>(null);
  const pct = (v: number) => (total ? Math.round((v / total) * 100) : 0);
  let acc = 0;
  const name = parts.map(p => `${p.name} ${rs(p.value)} (${pct(p.value)}%)`).join(', ');
  return (
    <div>
      <div className="relative" onPointerLeave={() => setTip(null)}>
        <div className="flex h-7 w-full gap-[2px] rounded-[4px] py-px" role="img" aria-label={total ? name : 'Nothing yet'}>
          {total ? shown.map(p => {
            const w = (p.value / total) * 100, mid = acc + w / 2;
            acc += w;
            return (
              <button key={p.name} type="button" aria-label={`${p.name}: ${rs(p.value)}, ${pct(p.value)}%`}
                className="relative h-full min-w-[3px] cursor-pointer rounded-[4px] outline-none transition-[opacity,transform,filter] duration-200 focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1"
                style={{ width: `${w}%`, background: p.color, opacity: tip && tip.p.name !== p.name ? 0.45 : 1, transform: tip?.p.name === p.name ? 'scaleY(1.12)' : undefined, filter: tip?.p.name === p.name ? 'brightness(1.08)' : undefined }}
                onPointerEnter={() => setTip({ p, at: mid })} onFocus={() => setTip({ p, at: mid })} onBlur={() => setTip(null)}>
                {w >= 13 && <span className="absolute inset-y-0 left-2 flex items-center text-[12px] font-bold" style={{ color: INK_ON[p.color] || '#fff' }}>{pct(p.value)}%</span>}
              </button>
            );
          }) : <div className="h-full w-full rounded-[4px] bg-line-soft" />}
        </div>
        {tip && (
          <div key={tip.p.name} role="status" className="chart-tip pointer-events-none absolute bottom-full z-10 mb-2 whitespace-nowrap rounded-xl border border-line bg-surface px-3 py-2 shadow-[0_10px_30px_rgba(18,38,29,.16)]"
            style={{ left: `${tip.at}%`, transform: `translateX(${tip.at < 15 ? '-10%' : tip.at > 85 ? '-90%' : '-50%'})` }}>
            <div className="text-[15px] font-extrabold leading-tight text-ink">{rs(tip.p.value)}</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-ink-3">
              <i aria-hidden className="inline-block h-0.5 w-3 rounded-full" style={{ background: tip.p.color }} />{tip.p.name} · {pct(tip.p.value)}%{tip.p.note ? ` · ${tip.p.note}` : ''}
            </div>
          </div>
        )}
      </div>
      {legend && (
        <ul className="mt-4 space-y-2.5">
          {parts.map(p => (
            <li key={p.name} className="flex items-center gap-2.5 text-[13.5px]">
              <i aria-hidden className="size-3 shrink-0 rounded-[3px]" style={{ background: p.color }} />
              <span className="font-semibold text-ink-2">{p.name}</span>
              {p.note && <span className="text-[12px] text-ink-3">{p.note}</span>}
              <b className="ml-auto tnum text-ink">{rs(p.value)}</b>
              <span className="tnum w-10 shrink-0 text-right text-[12px] font-semibold text-ink-3">{pct(p.value)}%</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------------- small figures ---------------- */
/** Thin meter for ranked lists: one hue, the track is a lighter step of the same ramp, fully rounded. */
export function Bar({ value, max, color = CHART.series, track = '#E3EFE7', tip }: {
  value: number; max: number; color?: string; track?: string;
  /** hover / focus tooltip (value first) shown above the end of the bar */
  tip?: { value: ReactNode; label: ReactNode };
}) {
  const w = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <div className={cn('group/bar relative py-1 outline-none', tip && 'cursor-pointer')} tabIndex={tip ? 0 : undefined}
      aria-label={tip ? `${typeof tip.label === 'string' ? tip.label : ''} ${typeof tip.value === 'string' ? tip.value : ''}`.trim() || undefined : undefined}>
      <div className="h-2 overflow-hidden rounded-full transition-transform duration-200 group-hover/bar:scale-y-150 group-focus-visible/bar:scale-y-150" style={{ background: track }} role="presentation">
        <i className="block h-full rounded-full transition-[width,filter] duration-500 group-hover/bar:brightness-110 motion-reduce:transition-none" style={{ width: `${w}%`, background: color }} />
      </div>
      {tip && (
        <div role="status" className="pointer-events-none absolute bottom-full z-10 mb-1 hidden whitespace-nowrap rounded-xl border border-line bg-surface px-3 py-1.5 shadow-[0_10px_30px_rgba(18,38,29,.16)] group-hover/bar:block group-hover/bar:[animation:tip-in_.16s_ease-out_both] group-focus-visible/bar:block"
          style={{ left: `${Math.min(88, Math.max(12, w))}%`, transform: 'translateX(-50%)' }}>
          <div className="tnum text-[14px] font-extrabold leading-tight text-ink">{tip.value}</div>
          <div className="text-[11.5px] text-ink-3">{tip.label}</div>
        </div>
      )}
    </div>
  );
}

/* ---------------- table view ---------------- */
/** "Chart | Table" switch for a chart card. */
export function ViewToggle({ value, onChange }: { value: 'chart' | 'table'; onChange: (v: 'chart' | 'table') => void }) {
  return (
    <div role="radiogroup" aria-label="Show as" className="inline-flex rounded-lg bg-line-soft p-0.5 text-[12px] font-semibold">
      {(['chart', 'table'] as const).map(v => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={cn('min-h-8 cursor-pointer rounded-md px-2.5 capitalize transition-colors duration-150', value === v ? 'bg-surface text-ink shadow-sm' : 'text-ink-3 hover:text-ink')}>
          {v}
        </button>
      ))}
    </div>
  );
}
/** The same numbers as the chart, as a table (newest first). */
export function SeriesTable({ points, label, unit = 'Bills' }: { points: Point[]; label: (p: Point) => string; unit?: string }) {
  const rows = useMemo(() => [...points].reverse(), [points]);
  const total = points.reduce((a, p) => a + p.t, 0);
  return (
    <div className="max-h-[260px] overflow-y-auto rounded-xl border border-line scroll-thin">
      <table className="w-full text-[13px]">
        <thead className="sticky top-0 bg-soft text-[11.5px] uppercase tracking-wide text-ink-3">
          <tr><th className="px-3 py-2 text-left font-semibold">Period</th><th className="px-3 py-2 text-right font-semibold">{unit}</th><th className="px-3 py-2 text-right font-semibold">Sales</th></tr>
        </thead>
        <tbody className="divide-y divide-line-soft">
          {rows.map(p => (
            <tr key={String(p.k)}><td className="px-3 py-1.5">{label(p)}</td><td className="px-3 py-1.5 text-right tnum">{p.n}</td><td className="px-3 py-1.5 text-right font-semibold tnum">{rs(p.t)}</td></tr>
          ))}
        </tbody>
        <tfoot className="bg-soft font-bold"><tr><td className="px-3 py-2">Total</td><td className="px-3 py-2 text-right tnum">{points.reduce((a, p) => a + p.n, 0)}</td><td className="px-3 py-2 text-right tnum">{rs(total)}</td></tr></tfoot>
      </table>
    </div>
  );
}
