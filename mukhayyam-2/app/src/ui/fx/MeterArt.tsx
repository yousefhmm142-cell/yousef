import { useId } from 'react'

/**
 * A kWh meter (the DIN-rail kind the office tests): beige case, dark glass and an LCD that shows `reading`.
 * Drawn in SVG with gradients for depth; it tilts a little with the pointer (styles/fx.css, .meter-art).
 */
export function MeterArt({ reading, label = 'kWh', size = 220 }: { reading?: number | string | null; label?: string; size?: number }) {
  const id = useId().replace(/:/g, '')
  const text = reading === null || reading === undefined || reading === '' ? '' : String(reading).replace(/[^\d.]/g, '').slice(0, 9)
  const shown = text ? text.padStart(8, ' ') : ''
  return (
    <div className="meter-art" style={{ width: size }} aria-hidden="true">
      <svg viewBox="0 0 400 400" width="100%" role="img">
        <defs>
          <linearGradient id={`${id}c`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f6f2ea" /><stop offset="1" stopColor="#d9d2c4" /></linearGradient>
          <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#fbf8f1" /><stop offset="1" stopColor="#e3dccd" /></linearGradient>
          <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#2c2c2e" /><stop offset=".5" stopColor="#1b1b1d" /><stop offset="1" stopColor="#3a3a3c" /></linearGradient>
          <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#fff" stopOpacity=".28" /><stop offset=".5" stopColor="#fff" stopOpacity="0" /></linearGradient>
          <linearGradient id={`${id}l`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#b9c0ad" /><stop offset="1" stopColor="#a6ae9a" /></linearGradient>
          <linearGradient id={`${id}d`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#b9aa92" /><stop offset="1" stopColor="#9a8b74" /></linearGradient>
          <filter id={`${id}sh`} x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="14" stdDeviation="12" floodColor="#000" floodOpacity=".28" /></filter>
        </defs>
        <g filter={`url(#${id}sh)`}>
          <rect x="62" y="40" width="276" height="320" rx="14" fill={`url(#${id}c)`} />
          <rect x="62" y="40" width="276" height="120" rx="14" fill="#fff" opacity=".35" />
          <rect x="52" y="140" width="296" height="150" rx="12" fill={`url(#${id}f)`} stroke="#fff" strokeOpacity=".8" />
          <rect x="70" y="158" width="260" height="112" rx="6" fill={`url(#${id}g)`} />
          <path d="M70 158h130l-70 112H70z" fill={`url(#${id}s)`} />
          <rect x="102" y="190" width="196" height="46" rx="3" fill={`url(#${id}l)`} stroke="#000" strokeOpacity=".35" />
          <text x="290" y="226" textAnchor="end" className="meter-ghost" fontSize="34">88888888</text>
          {shown && <text x="290" y="226" textAnchor="end" className="meter-lcd" fontSize="34">{shown}</text>}
          <text x="312" y="226" className="meter-unit" fontSize="11">{label}</text>
          <rect x="82" y="290" width="236" height="58" rx="8" fill={`url(#${id}d)`} />
          <path d="M170 322l22-9v18zM230 322l-22-9v18z" fill="#6f634f" />
          <rect x="196" y="312" width="8" height="20" rx="2" fill="#efe9dc" />
        </g>
      </svg>
    </div>
  )
}
