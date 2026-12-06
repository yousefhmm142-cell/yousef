import { useEffect, useState, type KeyboardEvent } from 'react'
import { cleanDecimalInput, formatAmount, parseDecimal } from '../../lib/numbers'
import { BANDS } from './loads'

// The paper's loads table, to type into: one column for each hour band (9 · 12 · 3 · 6 · 9 · 12) and the
// readings of that band stacked in it. Built for fast typing:
//  · Enter (or the phone's «التالي») goes to the next box: down the band, then on to the next hour.
//  · The arrows move around: ← → between hours (the next hour is on the left, as on the paper), ↑ ↓ inside an hour.
//  · The box is selected when reached, so typing replaces what was there; an empty one stays a dash.

interface BandGridProps {
  /** How many readings in every band (3 for a zone, 1 for a generator). */
  bands?: ReadonlyArray<{label:string;range:string;from?:number;to?:number}>
  rows: number
  /** [band][row] */
  values: ReadonlyArray<ReadonlyArray<number | null>>
  onChange(band: number, row: number, value: number | null): void
  max?: number
  suggested?: ReadonlyArray<{ row: number; value: number } | null>
  labels?: ReadonlyArray<ReadonlyArray<string>>
  /** A row under the bands with the mean of each one, shown once all its readings are typed. */
  average?: ReadonlyArray<number | null>
  unit?: string
  /** What the boxes are called for a screen reader, e.g. the zone or generator. */
  name: string
}

export function BandGrid({ bands=BANDS, rows, values, onChange, max, average, unit, name, suggested, labels }: BandGridProps) {
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const t = e.target as HTMLInputElement
    if (!t.matches?.('input[data-bg-b]')) return
    if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const key = e.key === 'Left' ? 'ArrowLeft' : e.key === 'Right' ? 'ArrowRight' : e.key
    if (key !== 'ArrowLeft' && key !== 'ArrowRight') return
    // One row of boxes: the next one is on the left (RTL), across hours and periods alike.
    const fields = Array.from(e.currentTarget.querySelectorAll<HTMLInputElement>('input[data-bg-b]:enabled'))
    const at = fields.indexOf(t)
    if (at < 0) return
    const next = fields[at + (key === 'ArrowLeft' ? 1 : -1)]
    e.preventDefault()
    next?.focus()
  }

  return (
    <div className="bg-wrap">
      <div className="bg" dir="rtl" style={{ gridTemplateColumns: `repeat(${bands.length},minmax(var(--bg-col,156px),1fr))` }} onKeyDown={onKeyDown} role="group" aria-label={`الأحمال حسب الساعة: ${name}`}>
        {bands.map((band, b) => (
          <div key={b} className="bg-col">
            <div className="bg-h">
              <b className="num">{band.label}</b>
              <small><bdi dir="ltr" className="num">{band.range.split(' ')[0]}</bdi>{band.range.includes(' ') && <> {band.range.split(' ')[1]}</>}</small>
            </div>
            <div className="bg-cells">
              {Array.from({ length: rows }, (_, r) => (
                <BandCell key={r} band={b} row={r} value={values[b]?.[r] ?? null} max={max}
                  label={labels?.[b]?.[r] ? `${name}، الساعة ${labels[b]![r]}` : `${name}، الساعة ${band.range}${rows > 1 ? `، القراءة ${r + 1}` : ''}`}
                  onChange={(v) => onChange(b, r, v)} />
              ))}
            </div>
            {average && (
              <div className="bg-avg" aria-label={`متوسط الساعة ${band.range}`}>
                {average[b] === null || average[b] === undefined ? <span className="bg-dash">—</span> : <b className="num">{formatAmount(average[b]!)}</b>}
              </div>
            )}
            {suggested?.[b] && values[b]?.[suggested[b]!.row] == null && (
              <button type="button" className="bg-suggestion"
                aria-label={`${name}، ${labels?.[b]?.[suggested[b]!.row] ?? band.range}، نفس السابق ${formatAmount(suggested[b]!.value)} ${unit ?? ''}`}
                onClick={() => onChange(b, suggested[b]!.row, suggested[b]!.value)}>
                <span>نفس السابق؟</span><b className="num">{formatAmount(suggested[b]!.value)}</b>
              </button>
            )}
          </div>
        ))}
      </div>
      {average && <p className="bg-cap">الصف الأخير: متوسط قراءات كل فترة{unit ? ` (${unit})` : ''}</p>}
    </div>
  )
}

function BandCell({ band, row, value, max, label, onChange }: { band: number; row: number; value: number | null; max?: number; label: string; onChange(v: number | null): void }) {
  const [focused, setFocused] = useState(false)
  const [text, setText] = useState(value === null ? '' : String(value))
  useEffect(() => {
    if (!focused) setText(value === null ? '' : String(value))
  }, [value, focused])
  const tooBig = max !== undefined && value !== null && value > max
  const input = (
    <input
      data-nav
      data-bg-b={band}
      data-bg-r={row}
      className="bg-in num"
      data-filled={value !== null || undefined}
      aria-invalid={tooBig || undefined}
      aria-label={label}
      inputMode="decimal"
      enterKeyHint="next"
      autoComplete="off"
      placeholder="—"
      value={focused ? text : value === null ? '' : formatAmount(value)}
      onFocus={(e) => {
        const box = e.currentTarget
        const start = value === null ? '' : String(value)
        setFocused(true)
        setText(start)
        // Selected at once (typing right after Enter replaces the old figure), and again a moment later for
        // phones, which drop the selection when the finger lifts; never once something new was typed.
        box.select()
        requestAnimationFrame(() => {
          if (document.activeElement === box && box.value === start) box.select()
        })
      }}
      onBlur={() => setFocused(false)}
      onChange={(e) => {
        const next = cleanDecimalInput(e.target.value)
        setText(next)
        onChange(parseDecimal(next))
      }}
    />
  )
  return input
}
