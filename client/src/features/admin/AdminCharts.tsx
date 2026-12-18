import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { rs, rsK } from '@/lib/format';
import type { Point } from '@/features/reports/charts';

function useBoxWidth(fallback: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(fallback);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => {
      const cw = Math.round(e.contentRect.width);
      if (cw > 0) setW(cw);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function niceScale(max: number, integerOnly = false) {
  const mx = Math.max(integerOnly ? 4 : 1, max);
  const mag = Math.pow(10, Math.floor(Math.log10(mx / 4)));
  const raw = [1, 2, 2.5, 5, 10].map(m => m * mag).find(v => v * 4 >= mx) || mx / 4;
  const step = integerOnly ? Math.max(1, Math.ceil(raw)) : raw;
  return { step, top: step * 4 };
}

/** Smooth Catmull-Rom / cubic Bezier SVG path through [x,y] points, clamped to baseline so curves never dip below zero. */
function smoothLinePath(pts: readonly (readonly [number, number])[], base: number): string {
  if (!pts.length) return '';
  if (pts.length === 1) return `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = Math.min(base, p1[1] + (p2[1] - p0[1]) / 6);
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = Math.min(base, p2[1] - (p3[1] - p1[1]) / 6);
    d += ` C${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

function pillBarPath(x: number, y: number, w: number, base: number, r = 6): string {
  const h = base - y;
  if (h <= 0) return '';
  const rr = Math.min(r, h, w / 2);
  return `M${x} ${base}V${y + rr}Q${x} ${y} ${x + rr} ${y}H${x + w - rr}Q${x + w} ${y} ${x + w} ${y + rr}V${base}Z`;
}

const TONES = {
  emerald: {
    top: '#2E8A5B',
    bottom: '#065F46',
    todayTop: '#9CCB6A',
    todayBottom: '#4F7A2C',
    line: '#187A53',
    wash: '#187A53',
    track: 'rgba(24, 122, 83, 0.055)',
    hoverBg: 'rgba(24, 122, 83, 0.09)',
  },
  amber: {
    top: '#F59E0B',
    bottom: '#B45309',
    todayTop: '#FBBF24',
    todayBottom: '#9A5B00',
    line: '#D97706',
    wash: '#D97706',
    track: 'rgba(217, 119, 6, 0.06)',
    hoverBg: 'rgba(217, 119, 6, 0.1)',
  },
  info: {
    top: '#3B82F6',
    bottom: '#1D4ED8',
    todayTop: '#60A5FA',
    todayBottom: '#2563B8',
    line: '#2563B8',
    wash: '#2563B8',
    track: 'rgba(37, 99, 184, 0.055)',
    hoverBg: 'rgba(37, 99, 184, 0.09)',
  },
} as const;

export type AdminChartTone = keyof typeof TONES;

/* ---------------- Sparkline for KPI cards ---------------- */
export function AdminSparkline({
  values,
  stroke = '#1E7F4F',
  fill = '#1E7F4F',
  height = 30,
}: {
  values: number[];
  stroke?: string;
  fill?: string;
  height?: number;
}) {
  const gid = useId().replace(/:/g, '');
  const W = 120;
  const H = height;
  const pad = 3;
  const ptsList = values.length ? values : [0, 0];
  const max = Math.max(1, ...ptsList);
  const pts = ptsList.map((v, i) => [
    ptsList.length === 1 ? W / 2 : (i * (W - pad * 2)) / (ptsList.length - 1) + pad,
    H - pad - ((Math.max(0, v) / max) * (H - pad * 2)),
  ] as const);
  const line = smoothLinePath(pts, H - pad);
  const area = pts.length ? `${line} L${pts[pts.length - 1][0].toFixed(1)} ${H - pad} L${pts[0][0].toFixed(1)} ${H - pad} Z` : '';
  const last = pts[pts.length - 1];
  const hasAny = ptsList.some(v => v > 0);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[30px] w-[108px] shrink-0 overflow-visible" aria-hidden>
      <defs>
        <linearGradient id={`spk-${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={fill} stopOpacity="0.28" />
          <stop offset="1" stopColor={fill} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      {hasAny && <path d={area} fill={`url(#spk-${gid})`} />}
      <path
        d={line}
        fill="none"
        stroke={stroke}
        strokeOpacity={hasAny ? 0.95 : 0.35}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {last && hasAny && (
        <circle cx={last[0]} cy={last[1]} r="3" fill={stroke} stroke="#fff" strokeWidth="1.4" />
      )}
    </svg>
  );
}

/* ---------------- Elevated Column + Smooth Area Chart ---------------- */
export function AdminTimeSeriesChart({
  points,
  mode,
  measure,
  tone = 'emerald',
  unit = 'payment',
  highlight,
  label,
  tick,
  height = 248,
}: {
  points: Point[];
  mode: 'bar' | 'area';
  measure: 'money' | 'count';
  tone?: AdminChartTone;
  unit?: string;
  highlight?: string | number;
  label: (p: Point, full?: boolean) => string;
  tick: (p: Point, i: number) => string;
  height?: number;
}) {
  const [box, W] = useBoxWidth(680);
  const gid = useId().replace(/:/g, '');
  const pal = TONES[tone];
  const val = (p: Point) => (measure === 'count' ? p.n : p.t);
  const fullVal = (v: number) => (measure === 'count' ? `${v} ${unit}${v === 1 ? '' : 's'}` : rs(v));
  const shortVal = (v: number) => (measure === 'count' ? String(Math.round(v)) : rsK(v));

  const n = points.length;
  const maxVal = Math.max(0, ...points.map(val));
  const hasData = maxVal > 0;
  const { step, top } = niceScale(maxVal, measure === 'count');
  const L = measure === 'count' ? 34 : 50;
  const R = 14;
  const T = 26;
  const B = 30;
  const H = height;
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const base = y(0);

  const avgVal = n > 0 ? points.reduce((a, p) => a + val(p), 0) / n : 0;
  const avgY = hasData && avgVal > 0 ? y(avgVal) : null;

  const [activeIdx, setActiveIdx] = useState<number | null>(null);
  const activePoint = activeIdx !== null ? points[activeIdx] : null;

  // Bar metrics
  const slot = (W - L - R) / Math.max(1, n);
  const bw = Math.min(26, Math.max(10, slot * 0.56));
  const maxI = points.reduce((best, p, i) => (val(p) > val(points[best]) ? i : best), 0);

  // Area metrics
  const ax = (i: number) => L + (n <= 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1));
  const areaPts = points.map((p, i) => [ax(i), y(val(p))] as const);
  const lineD = smoothLinePath(areaPts, base);
  const areaD = n ? `${lineD} L${areaPts[n - 1][0].toFixed(1)} ${base} L${areaPts[0][0].toFixed(1)} ${base} Z` : '';
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.min(7, Math.floor((W - L - R) / 62)))));

  const pickArea = (e: PointerEvent<SVGRectElement>) => {
    if (!n) return;
    const r = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    setActiveIdx(Math.max(0, Math.min(n - 1, Math.round(((px - L) / (W - L - R)) * (n - 1)))));
  };

  const onKeyArea = (e: KeyboardEvent) => {
    if (!n) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      setActiveIdx(c => Math.max(0, Math.min(n - 1, (c ?? n - 1) + (e.key === 'ArrowRight' ? 1 : -1))));
    }
  };

  const tipX = activeIdx === null
    ? 0
    : mode === 'bar'
      ? L + activeIdx * slot + slot / 2
      : ax(activeIdx);
  const tipY = activePoint ? Math.min(y(val(activePoint)), base - 10) : base;
  const fx = tipX / W;
  const fy = tipY / H;
  const shiftX = fx < 0.16 ? '0%' : fx > 0.84 ? '-100%' : '-50%';

  return (
    <div ref={box} className="relative" onPointerLeave={() => setActiveIdx(null)}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full overflow-visible outline-none"
        role="group"
        aria-label={`Admin ${unit} chart over ${n} days`}
      >
        <defs>
          <linearGradient id={`bar-grad-${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={pal.top} />
            <stop offset="1" stopColor={pal.bottom} />
          </linearGradient>
          <linearGradient id={`bar-today-${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={pal.todayTop} />
            <stop offset="1" stopColor={pal.todayBottom} />
          </linearGradient>
          <linearGradient id={`area-wash-${gid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={pal.wash} stopOpacity="0.24" />
            <stop offset="0.7" stopColor={pal.wash} stopOpacity="0.06" />
            <stop offset="1" stopColor={pal.wash} stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Horizontal Gridlines */}
        {[0, 1, 2, 3, 4].map(i => {
          const gy = y(step * i);
          return (
            <g key={i}>
              <line
                x1={L}
                x2={W - R}
                y1={gy}
                y2={gy}
                stroke={i === 0 ? '#C5D1C3' : '#E7EDE4'}
                strokeWidth="1"
                strokeDasharray={i === 0 ? undefined : '3 4'}
                shapeRendering="crispEdges"
              />
              <text x={L - 10} y={gy + 4} textAnchor="end" className="fill-ink-3 text-[11px] tnum">
                {shortVal(step * i)}
              </text>
            </g>
          );
        })}

        {/* Average Reference Line */}
        {avgY !== null && (
          <g aria-hidden>
            <line
              x1={L}
              x2={W - R}
              y1={avgY}
              y2={avgY}
              stroke={pal.line}
              strokeOpacity="0.45"
              strokeWidth="1.25"
              strokeDasharray="5 4"
            />
            <rect x={W - R - 46} y={avgY - 10} width={44} height={18} rx={9} fill="#FFFFFF" stroke="#DFE7DC" />
            <text x={W - R - 24} y={avgY + 3} textAnchor="middle" className="fill-ink-2 text-[10px] font-bold tnum">
              Avg {shortVal(avgVal)}
            </text>
          </g>
        )}

        {mode === 'bar' ? (
          points.map((p, i) => {
            const v = val(p);
            const x = L + i * slot + (slot - bw) / 2;
            const yt = y(v);
            const isToday = p.k === highlight;
            const isOn = activeIdx === i;
            const isPeak = v > 0 && i === maxI;
            const showDate = n <= 10 || i % 2 === 0 || i === n - 1 || isOn;

            return (
              <g
                key={String(p.k)}
                tabIndex={0}
                role="img"
                aria-label={`${label(p, true)}: ${fullVal(v)}`}
                className="cursor-pointer outline-none"
                onPointerEnter={() => setActiveIdx(i)}
                onFocus={() => setActiveIdx(i)}
                onBlur={() => setActiveIdx(null)}
              >
                {/* Soft day slot track so 0-value days form an intentional clean grid */}
                <rect
                  x={x}
                  y={T}
                  width={bw}
                  height={Math.max(0, base - T)}
                  rx={6}
                  fill={isOn ? pal.hoverBg : pal.track}
                  className="transition-colors duration-150"
                />

                {v > 0 ? (
                  <path
                    d={pillBarPath(x, Math.min(yt, base - 4), bw, base, 6)}
                    fill={isToday ? `url(#bar-today-${gid})` : `url(#bar-grad-${gid})`}
                    opacity={activeIdx !== null && !isOn ? 0.42 : 1}
                    style={{
                      transformBox: 'fill-box',
                      transformOrigin: 'bottom',
                      transform: isOn ? 'scaleY(1.03)' : 'none',
                      transition: 'transform .2s cubic-bezier(.2,.8,.2,1), opacity .15s',
                      filter: isOn ? 'brightness(1.08)' : undefined,
                    }}
                  />
                ) : (
                  <rect x={x + 2} y={base - 2} width={Math.max(4, bw - 4)} height={2} rx={1} fill="#C5D1C3" opacity={isOn ? 0.9 : 0.45} />
                )}

                {/* Direct callout badge on peak or today */}
                {(isPeak || (isToday && v > 0)) && !isOn && (
                  <text x={x + bw / 2} y={Math.max(12, yt - 7)} textAnchor="middle" className="fill-ink text-[10.5px] font-bold tnum">
                    {shortVal(v)}
                  </text>
                )}

                {showDate && (
                  <text
                    x={x + bw / 2}
                    y={H - 8}
                    textAnchor="middle"
                    className={cn('text-[10.5px] tnum', isToday || isOn ? 'fill-ink font-bold' : 'fill-ink-3')}
                  >
                    {tick(p, i)}
                  </text>
                )}
              </g>
            );
          })
        ) : (
          <g
            tabIndex={0}
            role="group"
            aria-label="Smooth trend graph. Use left and right arrows to inspect days."
            onKeyDown={onKeyArea}
            onFocus={() => setActiveIdx(c => c ?? n - 1)}
            onBlur={() => setActiveIdx(null)}
            className="outline-none"
          >
            {points.map((p, k) =>
              (k % every === 0 || k === n - 1) && !(k === n - 1 && k % every && k % every < every / 2) ? (
                <text key={k} x={ax(k)} y={H - 8} textAnchor="middle" className="fill-ink-3 text-[10.5px] tnum">
                  {tick(p, k)}
                </text>
              ) : null,
            )}

            {n > 0 && <path d={areaD} fill={`url(#area-wash-${gid})`} />}
            {n > 0 && (
              <path
                d={lineD}
                fill="none"
                stroke={pal.line}
                strokeWidth={activeIdx === null ? 2.5 : 3}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Subtle vertex dots */}
            {hasData &&
              areaPts.map(([px, py], idx) => (
                <circle
                  key={idx}
                  cx={px}
                  cy={py}
                  r={activeIdx === idx ? 5 : points[idx] && val(points[idx]) > 0 ? 2.8 : 0}
                  fill={activeIdx === idx ? pal.line : '#FFFFFF'}
                  stroke={pal.line}
                  strokeWidth={activeIdx === idx ? 2.5 : 1.75}
                />
              ))}

            {/* Active Crosshair */}
            {activeIdx !== null && activePoint && (
              <g aria-hidden>
                <line
                  x1={ax(activeIdx)}
                  x2={ax(activeIdx)}
                  y1={T - 6}
                  y2={base}
                  stroke={pal.line}
                  strokeOpacity="0.4"
                  strokeWidth="1.25"
                  strokeDasharray="3 3"
                />
                <circle cx={ax(activeIdx)} cy={y(val(activePoint))} r="7" fill={pal.line} className="pt-ring" />
                <circle cx={ax(activeIdx)} cy={y(val(activePoint))} r="5" fill={pal.line} stroke="#FFFFFF" strokeWidth="2" />
              </g>
            )}

            {/* Resting peak annotation */}
            {hasData && activeIdx === null && points[maxI] && (
              <g aria-hidden>
                <circle cx={ax(maxI)} cy={y(val(points[maxI]))} r="5" fill={pal.line} stroke="#FFFFFF" strokeWidth="2" />
                <text
                  x={ax(maxI) + (maxI > n / 2 ? -8 : 8)}
                  y={Math.max(14, y(val(points[maxI])) - 10)}
                  textAnchor={maxI > n / 2 ? 'end' : 'start'}
                  className="fill-ink text-[11px] font-bold tnum"
                >
                  Peak {shortVal(val(points[maxI]))} · {tick(points[maxI], maxI)}
                </text>
              </g>
            )}

            <rect
              x={L}
              y={0}
              width={Math.max(1, W - L - R)}
              height={H}
              fill="transparent"
              className="cursor-crosshair"
              onPointerMove={pickArea}
              onPointerDown={pickArea}
            />
          </g>
        )}
      </svg>

      {!hasData && (
        <div className="pointer-events-none absolute inset-x-0 top-[44%] flex justify-center">
          <span className="rounded-full border border-line bg-white/95 px-3.5 py-1 text-[11.5px] font-medium text-ink-3 shadow-sm">
            No {unit}s recorded in this 14-day window yet
          </span>
        </div>
      )}

      {/* Rich Floating Tooltip */}
      {activePoint && activeIdx !== null && (
        <div
          role="status"
          aria-live="polite"
          className="chart-tip pointer-events-none absolute z-20 min-w-[146px] whitespace-nowrap rounded-2xl border border-line bg-white/95 px-3.5 py-2.5 text-left shadow-[0_12px_32px_rgba(18,38,29,.16)] backdrop-blur-sm"
          style={{
            left: `${fx * 100}%`,
            top: `${fy * 100}%`,
            transform: `translate(${shiftX}, calc(-100% - 12px))`,
          }}
        >
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-3">
            <span className="size-2 rounded-full" style={{ background: pal.line }} />
            <span>{label(activePoint, true)}</span>
          </div>
          <div className="tnum mt-1 text-[16px] font-extrabold leading-tight text-ink">
            {fullVal(val(activePoint))}
          </div>
          <div className="mt-0.5 text-[11.5px] text-ink-2">
            {measure === 'money'
              ? `${activePoint.n} approved ${unit}${activePoint.n === 1 ? '' : 's'}`
              : activePoint.t > 0
                ? `${rs(activePoint.t)} verified`
                : 'No monetary amount'}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---------------- Interactive SVG Donut Ring Chart ---------------- */
export interface DonutSegment {
  key: string;
  label: string;
  value: number;
  amount?: number;
  color: string;
}

export function AdminDonutChart({
  segments,
  centerValue,
  centerLabel,
  onSelect,
}: {
  segments: DonutSegment[];
  centerValue: ReactNode;
  centerLabel: string;
  onSelect?: (key: string) => void;
}) {
  const [hovered, setHovered] = useState<string | null>(null);
  const total = segments.reduce((a, s) => a + Math.max(0, s.value), 0);
  const nonZero = segments.filter(s => s.value > 0);

  const size = 148;
  const stroke = 17;
  const r = (size - stroke) / 2;
  const C = 2 * Math.PI * r;
  const gap = nonZero.length > 1 ? 3.5 : 0;

  const slices = nonZero.reduce<{ items: (DonutSegment & { dash: number; offset: number; pct: number })[]; acc: number }>(
    (state, seg) => {
      const share = seg.value / Math.max(1, total);
      const len = Math.max(3, share * C - gap);
      const pct = Math.round(share * 100);
      state.items.push({ ...seg, dash: len, offset: -state.acc, pct });
      state.acc += share * C;
      return state;
    },
    { items: [], acc: 0 },
  ).items;

  const activeSlice = slices.find(s => s.key === hovered);

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
      {/* SVG Ring */}
      <div className="relative grid size-[148px] shrink-0 place-items-center">
        <svg viewBox={`0 0 ${size} ${size}`} className="size-full -rotate-90 overflow-visible" role="img" aria-label={centerLabel}>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#EDF2EA" strokeWidth={stroke} />
          {slices.map(s => {
            const on = hovered === s.key;
            return (
              <circle
                key={s.key}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={s.color}
                strokeWidth={on ? stroke + 4 : stroke}
                strokeDasharray={`${s.dash} ${C}`}
                strokeDashoffset={s.offset}
                strokeLinecap={nonZero.length === 1 ? 'round' : 'butt'}
                className="cursor-pointer transition-all duration-200"
                style={{ opacity: hovered && !on ? 0.35 : 1 }}
                onMouseEnter={() => setHovered(s.key)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => onSelect?.(s.key)}
              />
            );
          })}
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
          <b className="tnum text-[22px] font-extrabold leading-none text-ink">
            {activeSlice ? activeSlice.value : centerValue}
          </b>
          <span className="mt-1 line-clamp-2 text-[10.5px] font-semibold leading-tight text-ink-3">
            {activeSlice ? `${activeSlice.label} (${activeSlice.pct}%)` : centerLabel}
          </span>
        </div>
      </div>

      {/* Interactive Legend Grid */}
      <div className="grid w-full min-w-0 flex-1 grid-cols-2 gap-2">
        {segments.map(seg => {
          const pct = total > 0 ? Math.round((seg.value / total) * 100) : 0;
          const on = hovered === seg.key;
          return (
            <button
              key={seg.key}
              type="button"
              onMouseEnter={() => setHovered(seg.key)}
              onMouseLeave={() => setHovered(null)}
              onFocus={() => setHovered(seg.key)}
              onBlur={() => setHovered(null)}
              onClick={() => onSelect?.(seg.key)}
              className={cn(
                'flex cursor-pointer flex-col rounded-xl border px-3 py-2 text-left transition-all duration-150',
                on ? 'border-brand-700/40 bg-soft shadow-sm' : 'border-line-soft bg-white hover:bg-soft/60',
              )}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span className="flex min-w-0 items-center gap-1.5 text-[11.5px] font-semibold text-ink-2">
                  <i aria-hidden className="size-2.5 shrink-0 rounded-full" style={{ background: seg.color }} />
                  <span className="truncate">{seg.label}</span>
                </span>
                <span className="tnum text-[11px] font-semibold text-ink-3">{pct}%</span>
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <b className="tnum text-[15px] font-extrabold text-ink">{seg.value}</b>
                {seg.amount !== undefined && (
                  <span className="tnum truncate text-[11.5px] font-semibold text-ink-3">{rs(seg.amount)}</span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- Elevated Meter Bar Row ---------------- */
export function AdminMeterBar({
  label,
  rightText,
  subText,
  value,
  max,
  colorFrom,
  colorTo,
}: {
  label: string;
  rightText: ReactNode;
  subText?: ReactNode;
  value: number;
  max: number;
  colorFrom: string;
  colorTo: string;
}) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <div className="group rounded-xl border border-transparent px-2.5 py-2 transition-colors hover:border-line-soft hover:bg-soft/70">
      <div className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className="font-bold text-ink">{label}</span>
        <div className="flex items-baseline gap-2">
          {subText && <span className="tnum text-[11.5px] text-ink-3">{subText}</span>}
          <b className="tnum text-ink">{rightText}</b>
        </div>
      </div>
      <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-line-soft/90">
        <div
          className="h-full rounded-full transition-[width,filter] duration-500 group-hover:brightness-105 motion-reduce:transition-none"
          style={{
            width: `${value > 0 ? Math.max(3, pct) : 0}%`,
            background: `linear-gradient(90deg, ${colorFrom}, ${colorTo})`,
          }}
        />
      </div>
    </div>
  );
}
