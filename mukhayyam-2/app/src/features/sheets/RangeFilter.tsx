import { CalendarRange, X } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Chip } from '../../ui/form'
import { addDays, describeDay, todayISO, type ISODate } from '../../lib/dates'

/** The first and last day of the month that holds `d`. */
const monthOf = (d: ISODate): [ISODate, ISODate] => {
  const [y, m] = d.split('-').map(Number)
  return [`${d.slice(0, 8)}01`, new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10)]
}

/** The days from `from` to `to`, both counted. */
export const rangeDays = (from: ISODate, to: ISODate) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1

/**
 * «From date … to date»: two date boxes with quick choices, and a line that says plainly which days are shown.
 * An empty pair means «everything».
 */
export function RangeFilter({ from, to, onChange, applyLabel, onApply, allowAll = true }: {
  from: ISODate | ''
  to: ISODate | ''
  onChange(from: ISODate | '', to: ISODate | ''): void
  /** A button that takes the period somewhere else (the manager's day pages open the reports for it). */
  applyLabel?: string
  onApply?(from: ISODate, to: ISODate): void
  allowAll?: boolean
}) {
  const today = todayISO()
  const set = (f: ISODate | '', t: ISODate | '') => onChange(f && t && f > t ? t : f, f && t && f > t ? f : t)
  const last = (days: number): [ISODate, ISODate] => [addDays(today, 1 - days), today]
  const [thisFrom, thisTo] = monthOf(today)
  const [prevFrom, prevTo] = monthOf(addDays(thisFrom, -1))
  const chips: Array<[string, ISODate, ISODate]> = [
    ['آخر 7 أيام', ...last(7)],
    ['آخر 30 يوم', ...last(30)],
    ['هالشهر', thisFrom, thisTo > today ? today : thisTo],
    ['الشهر الماضي', prevFrom, prevTo],
  ]
  const active = from || to
  const text = !active
    ? 'كل الأيام'
    : from && to
      ? `من ${describeDay(from).weekday} ${describeDay(from).date} ← إلى ${describeDay(to).weekday} ${describeDay(to).date} · ${rangeDays(from, to)} يوم`
      : from ? `من ${describeDay(from).date} وما بعده` : `حتى ${describeDay(to as ISODate).date}`
  return (
    <section className="range-filter card" aria-label="تحديد فترة">
      <div className="range-row">
        <span className="range-ico"><CalendarRange size={18} aria-hidden="true" /></span>
        <label className="field"><span className="label">من تاريخ</span><input className="input" type="date" value={from} max={to || today} onChange={(e) => set(e.target.value as ISODate | '', to)} /></label>
        <label className="field"><span className="label">إلى تاريخ</span><input className="input" type="date" value={to} min={from || undefined} max={today} onChange={(e) => set(from, e.target.value as ISODate | '')} /></label>
        {applyLabel && onApply && (
          <button type="button" className="btn primary" disabled={!from || !to} onClick={() => from && to && onApply(from, to)}>{applyLabel}</button>
        )}
        {allowAll && active && <button type="button" className="btn" onClick={() => onChange('', '')}><X size={15} aria-hidden="true" /> مسح الفترة</button>}
      </div>
      <div className="range-chips">
        {chips.map(([label, f, t]) => <Chip key={label} pressed={from === f && to === t} onClick={() => set(f, t)}>{label}</Chip>)}
      </div>
      <p className="range-text num" aria-live="polite"><b>الفترة المعروضة:</b> {text}</p>
    </section>
  )
}

/** On a manager's day page: pick «from … to …» and open the reports for exactly those days. */
export function PeriodLink({ noun }: { noun: string }) {
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState<ISODate | ''>(addDays(todayISO(), -6))
  const [to, setTo] = useState<ISODate | ''>(todayISO())
  if (!open) return <button type="button" className="btn range-open" onClick={() => setOpen(true)}><CalendarRange size={16} aria-hidden="true" /> عرض فترة (من تاريخ لتاريخ)</button>
  return (
    <RangeFilter
      from={from}
      to={to}
      allowAll={false}
      onChange={(f, t) => { setFrom(f); setTo(t) }}
      applyLabel={`اعرض ${noun} هالفترة`}
      onApply={(f, t) => navigate(`/reports?from=${f}&to=${t}`)}
    />
  )
}
