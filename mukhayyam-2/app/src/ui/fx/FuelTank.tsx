import { useEffect, useId, useState } from 'react'
import { usePageVisible, useReducedMotion } from '../../lib/motion'

/** The site's diesel tank holds 3 cubic metres. */
export const TANK_LITERS = 3000

/** The tank on the diesel card: a steel vessel with the diesel inside (by its 3 m³ capacity) and a 0–3 scale. */
export function FuelTank({ liters, days, warn, danger }: { liters: number | null; days: number | null; warn: number; danger: number }) {
  const visible = usePageVisible()
  const reduced = useReducedMotion()
  const [ready, setReady] = useState(false)
  const id = useId().replace(/:/g, '')
  useEffect(() => { const raf = requestAnimationFrame(() => setReady(true)); return () => cancelAnimationFrame(raf) }, [])
  const level = liters === null ? 0 : Math.max(0, Math.min(1, liters / TANK_LITERS))
  const tone = days === null && liters === null ? 'muted' : days !== null && days < danger ? 'danger' : days !== null && days < warn ? 'warn' : 'fuel'
  const top = 16, h = 100
  return <svg className="fx-fuel" viewBox="0 0 100 136" role="img" aria-label={liters === null ? 'الخزان' : `الخزان: ${Math.round(liters)} لتر من ${TANK_LITERS}`} data-tone={tone} data-paused={!visible || undefined}>
    <defs>
      <clipPath id={`${id}c`}><rect x="8" y={top} width="60" height={h} rx="13" /></clipPath>
      <linearGradient id={`${id}f`} x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="var(--tk-a)" /><stop offset="1" stopColor="var(--tk-b)" /></linearGradient>
      <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#fff" stopOpacity=".5" /><stop offset=".4" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".2" /></linearGradient>
    </defs>
    <rect x="28" y="4" width="20" height="12" rx="4" className="fx-tk-cap" />
    <rect x="18" y="116" width="8" height="14" rx="2" className="fx-tk-cap" /><rect x="50" y="116" width="8" height="14" rx="2" className="fx-tk-cap" />
    <rect x="8" y={top} width="60" height={h} rx="13" className="fx-tk-body" />
    <g clipPath={`url(#${id}c)`}>
      <g className="fx-fuel-fill" style={{ transform: `translateY(${h * (1 - ((ready || reduced) ? level : 0))}px)` }}>
        <rect x="8" y={top} width="60" height={h + 6} fill={`url(#${id}f)`} />
        <g transform={`translate(0 ${top})`}><path className="fx-fuel-wave" d="M-52 0 q14 -7 28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0 t28 0 V12 H-52Z" fill="var(--tk-b)" opacity=".95" /></g>
      </g>
      <rect x="8" y={top} width="60" height={h} fill={`url(#${id}s)`} />
      {[1, 2].map((i) => <line key={i} x1="8" x2="68" y1={top + (h * i) / 3} y2={top + (h * i) / 3} className="fx-tk-rib" />)}
    </g>
    <rect x="8" y={top} width="60" height={h} rx="13" className="fx-tk-edge" strokeDasharray={liters === null ? '4 4' : undefined} />
    {[0, 1, 2, 3].map((m) => { const y = top + h - (h * m) / 3; return <g key={m} className="fx-tk-scale"><line x1="72" x2="80" y1={y} y2={y} /><text x="84" y={y + 3.5}>{m}</text></g> })}
    <text x="90" y="12" className="fx-tk-unit">م³</text>
  </svg>
}
