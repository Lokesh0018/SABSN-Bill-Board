import { rs, rsK } from '@/lib/format';

export interface Point { k: string | number; t: number; n: number }

/** Area + line chart with a rounded y-axis scale and hover titles on every point. */
export function TrendChart({ points, label }: { points: Point[]; label: (p: Point, full?: boolean) => string }) {
  const W = 640, H = 220, L = 48, R = 10, T = 14, B = 26, n = points.length;
  const mx = Math.max(1, ...points.map(p => p.t));
  const mag = Math.pow(10, Math.floor(Math.log10(mx / 4)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(v => v * 4 >= mx) || mx / 4;
  const top = step * 4;
  const x = (i: number) => L + (n === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (n - 1));
  const y = (v: number) => T + (H - T - B) * (1 - v / top);
  const pts = points.map((p, i) => [x(i), y(p.t)] as const);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const area = `${line} L${pts[n - 1][0].toFixed(1)} ${y(0)} L${pts[0][0].toFixed(1)} ${y(0)} Z`;
  const every = Math.max(1, Math.ceil(n / 10));
  const colW = (W - L - R) / Math.max(1, n);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Sales trend">
      <defs>
        <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#88BB55" stopOpacity=".3" /><stop offset="1" stopColor="#88BB55" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0, 0.25, 0.5, 0.75, 1].map(f => (
        <g key={f}>
          <line x1={L} x2={W - R} y1={y(top * f)} y2={y(top * f)} stroke="#EFE9E2" />
          <text x={L - 8} y={y(top * f) + 4} textAnchor="end" className="fill-ink-3 text-[10px]">{rsK(top * f)}</text>
        </g>
      ))}
      <path d={area} fill="url(#trend-fill)" />
      <path d={line} fill="none" stroke="#0B6646" strokeWidth={2.4} strokeLinejoin="round" strokeLinecap="round" />
      {pts.map((p, i) => (
        <g key={i}>
          {n <= 40 && <circle cx={p[0]} cy={p[1]} r={3.2} fill="#fff" stroke="#0B6646" strokeWidth={2} />}
          <rect x={p[0] - colW / 2} y={T} width={colW} height={H - T - B} fill="transparent">
            <title>{`${label(points[i], true)}: ${rs(points[i].t)} · ${points[i].n} bills`}</title>
          </rect>
          {(i % every === 0 || i === n - 1) && !(i === n - 1 && i % every && i % every < every / 2) && (
            <text x={p[0]} y={H - 6} textAnchor="middle" className="fill-ink-3 text-[10px]">{label(points[i])}</text>
          )}
        </g>
      ))}
    </svg>
  );
}

export function Donut({ parts, center, sub }: { parts: { v: number; c: string }[]; center: string; sub: string }) {
  const r = 52, c = 2 * Math.PI * r, tot = parts.reduce((a, p) => a + p.v, 0);
  let off = 0;
  return (
    <svg viewBox="0 0 140 140" className="size-36 shrink-0">
      <circle r={r} cx={70} cy={70} fill="none" stroke="#F1EDE8" strokeWidth={16} />
      {tot > 0 && parts.filter(p => p.v > 0).map((p, i) => {
        const len = (p.v / tot) * c;
        const el = <circle key={i} r={r} cx={70} cy={70} fill="none" stroke={p.c} strokeWidth={16} strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-off} transform="rotate(-90 70 70)" />;
        off += len;
        return el;
      })}
      <text x={70} y={68} textAnchor="middle" className="fill-ink text-[17px] font-extrabold">{center}</text>
      <text x={70} y={86} textAnchor="middle" className="fill-ink-3 text-[10.5px]">{sub}</text>
    </svg>
  );
}

export function Bar({ value, max, color = '#88BB55' }: { value: number; max: number; color?: string }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-line-soft">
      <i className="block h-full rounded-full" style={{ width: `${Math.max(0, (value / Math.max(1, max)) * 100)}%`, background: color }} />
    </div>
  );
}
