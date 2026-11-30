import { useEffect, useState, type KeyboardEvent } from 'react'
import { cleanDecimalInput, formatAmount, parseDecimal } from '../../lib/numbers'
import { BANDS } from './loads'
import { hourLabel } from './generatorHours'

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
    const b = Number(t.dataset.bgB)
    const r = Number(t.dataset.bgR)
    // On the paper the first hour is on the right, so the next hour is to the left.
    if (e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
    const key = e.key === 'Left' ? 'ArrowLeft' : e.key === 'Right' ? 'ArrowRight' : e.key
    if (labels && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      const fields = Array.from(e.currentTarget.querySelectorAll<HTMLInputElement>('input[data-bg-b]:enabled'))
      const at = fields.indexOf(t)
      if (at < 0) return
      const next = fields[at + (key === 'ArrowLeft' ? 1 : -1)]
      e.preventDefault()
      // A physical left arrow advances in this RTL grid, including across period cards.
      next?.focus()
      return
    }
    const to =
      key === 'ArrowLeft' ? [b + 1, r] : key === 'ArrowRight' ? [b - 1, r] : e.key === 'ArrowDown' ? [b, r + 1] : e.key === 'ArrowUp' ? [b, r - 1] : null
    if (!to) return
    const next = e.currentTarget.querySelector<HTMLInputElement>(`input[data-bg-b="${to[0]}"][data-bg-r="${to[1]}"]`)
    if (!next) return
    e.preventDefault()
    next.focus()
  }

  if (labels) return (
    <div className="bg-hourly-cards" dir="rtl" onKeyDownCapture={onKeyDown} role="group" aria-label={`الأحمال حسب الساعة: ${name}`}>
      {bands.map((band, b) => {
        const hint = suggested?.[b]
        const mean = average?.[b] ?? null
        return <div className="bg-hourly-period" key={b}>
          <div className="bg-period-heading">
            <span>الفترة</span>
            <strong className="bg-period-range num" dir="ltr">
              {band.from !== undefined && band.to !== undefined ? <>
                <PeriodTime minutes={band.from} />
                <span className="bg-period-dash" aria-hidden="true">–</span>
                <span className="sr-only">إلى</span>
                <PeriodTime minutes={band.to} />
              </> : <bdi>{band.range}</bdi>}
            </strong>
          </div>
          <div className="bg-hourly-inputs">
            {labels[b]?.map((hourLabel, r) => (
              <BandCell key={hourLabel} band={b} row={r} col={r+1} gridRow={1} value={values[b]?.[r] ?? null}
                max={max} hourLabel={hourLabel} label={`${name}، الساعة ${hourLabel}`} onChange={v=>onChange(b,r,v)} />
            ))}
          </div>
          <div className="bg-period-mean"><span>متوسط الفترة</span><b className="num">{mean === null ? '—' : formatAmount(mean)}</b></div>
          {hint && values[b]?.[hint.row] == null && <button type="button" className="bg-suggestion"
            aria-label={`${name}، الساعة ${labels[b]?.[hint.row]}، نفس السابق ${formatAmount(hint.value)} ${unit ?? ''}`}
            onClick={e=>{
              const input=e.currentTarget.parentElement?.querySelector<HTMLInputElement>(`input[data-bg-r="${hint.row}"]`)
              if (input?.value === '') onChange(b,hint.row,hint.value)
            }}>
            <span>نفس السابق؟</span><b className="num">{formatAmount(hint.value)} <small>{unit}</small></b>
          </button>}
        </div>
      })}
    </div>
  )

  return (
    <div className="bg-wrap" data-extended={bands.length>6 || undefined}><div className="bg" style={{gridTemplateColumns:`repeat(${bands.length},minmax(0,1fr))`}} onKeyDown={onKeyDown} role="group" aria-label={`الأحمال حسب الساعة: ${name}`}>
      {/* Heads first, then the boxes hour by hour (this is the order Enter and Tab follow). */}
      {bands.map((band, b) => (
        <div key={`h${b}`} className="bg-h" style={{ gridColumn: b + 1, gridRow: 1 }}>
          <b className="num">{band.label}</b>
          <small className="num" dir="ltr">{band.range}</small>
        </div>
      ))}
      {bands.flatMap((band, b) =>
        Array.from({ length: rows }, (_, r) => (
          <BandCell
            key={`${b}-${r}`}
            band={b}
            row={r}
            col={b + 1}
            gridRow={r + 2}
            value={values[b]?.[r] ?? null}
            max={max}
            label={`${name}، الساعة ${band.range}${rows > 1 ? `، القراءة ${r + 1}` : ''}`}
            onChange={(v) => onChange(b, r, v)}
          />
        )),
      )}
      {average &&
        bands.map((band, b) => (
          <div key={`a${b}`} className="bg-avg" style={{ gridColumn: b + 1, gridRow: rows + 2 }} aria-label={`متوسط الساعة ${band.range}`}>
            {average[b] === null || average[b] === undefined ? <span className="bg-dash">—</span> : <b className="num">{formatAmount(average[b]!)}</b>}
          </div>
        ))}
      {average && <p className="bg-cap" style={{ gridColumn: '1 / -1', gridRow: rows + 3 }}>الصف الأخير: المتوسط الحسابي للقراءات الثلاثة{unit ? ` (${unit})` : ''}</p>}
    </div></div>
  )
}

function PeriodTime({ minutes }: { minutes: number }) {
  const [hour, meridiem] = hourLabel(minutes / 60).split(' ')
  return <span className="bg-period-time"><bdi>{hour}</bdi><small>{meridiem}</small></span>
}

function BandCell({ band, row, col, gridRow, value, max, label, hourLabel, onChange }: { band: number; row: number; col: number; gridRow: number; value: number | null; max?: number; label: string; hourLabel?: string; onChange(v: number | null): void }) {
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
      style={hourLabel ? undefined : { gridColumn: col, gridRow }}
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
  return hourLabel ? <label className="bg-hour" style={{ gridColumn: col, gridRow }}><span>{hourLabel}</span>{input}</label> : input
}
