import { MessageCircle, Printer } from 'lucide-react'
import { Fragment, useEffect, useState } from 'react'
import { isDemo } from '../../config'
import { addDays, describeDay, isoNoon, todayISO, type ISODate } from '../../lib/dates'
import { clock12, formatWeekday } from '../../lib/format'
import { sendSheetOnWhatsApp } from '../../lib/sheetPdf'
import type { Employee } from '../../types'
import { Segmented } from '../../ui/form'
import { useToast } from '../../ui/Toast'
import { Button } from '../../ui/primitives'
import { SignFooter } from '../sheets/signers'
import { stamp } from '../sheets/ui'
import { sheetPeople, useAttendanceData, type OlderRows } from './attendanceData'
import { rangeDays, weeksOf } from './range'
import { CACHE_DAYS, fetchAttendanceRange } from './repo'
import { dayLabel, groupHeading, groupOf, groupOptions, isColumn, sheetGroups, sheetName, weekTotals, type DayResult, type Schedule, type SheetChoice, type SheetGroup } from './rules'
import { WeekTable, type SheetTable, type WeekRow } from './WeekTable'

const shortDate = (d: ISODate) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`

/** Attendance over any period the manager picks, on screen and on paper. */
export function RangeSheet({ onOpen }: { onOpen(e: Employee, date: ISODate): void }) {
  const today = todayISO()
  const [from, setFrom] = useState<ISODate>(() => `${today.slice(0, 8)}01`)
  const [to, setTo] = useState<ISODate>(today)
  const [group, setGroup] = useState<SheetChoice>('all')
  const [who, setWho] = useState('')
  const [sharing, setSharing] = useState(false)
  const toast = useToast()
  const days = rangeDays(from, to)
  const start = days[0]
  const end = days[days.length - 1]

  // The device keeps the last months only: an older period is asked from the server.
  const cacheFrom = addDays(today, 1 - CACHE_DAYS)
  const oldTo = end && end < cacheFrom ? end : cacheFrom
  const key = !isDemo && start && start < cacheFrom ? `${start}|${oldTo}` : ''
  const [older, setOlder] = useState<{ key: string; rows: OlderRows | null }>()
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (!key) return
    let alive = true
    const [a, b] = key.split('|') as [ISODate, ISODate]
    setOlder(undefined)
    fetchAttendanceRange(a, b).then(
      (rows) => alive && setOlder({ key, rows }),
      () => alive && setOlder({ key, rows: null }),
    )
    return () => {
      alive = false
    }
  }, [key, tries])
  const loaded = key && older?.key === key ? older : undefined
  const data = useAttendanceData(loaded?.rows)
  const missing = !!key && !loaded?.rows

  const inGroup = sheetGroups(group).flatMap((g) => sheetPeople(data, g))
  const groupFor = (e: Employee) => groupOf(data.scheduleOf(e)?.name)
  const one = inGroup.find((e) => e.id === who)
  const rows: WeekRow[] = missing
    ? []
    : (one ? [one] : inGroup).map((e) => {
        const results = days.map((d) => data.day(e, d)).filter((x): x is DayResult => !!x)
        return { e, results, totals: weekTotals(results) }
      })
  const list = one ? (rows[0]?.results ?? []) : []
  const period = start && end ? fromTo(start, end) : ''
  const title = `${sheetName(group)} · مخيم (2)`
  const groups = one ? [groupFor(one)] : sheetGroups(group)

  async function sendPdf() {
    const el = document.querySelector<HTMLElement>('.print-sheet')
    if (!el || !start || !end) return
    setSharing(true)
    try {
      const res = await sendSheetOnWhatsApp(el, `كشف الحضور ${start} - ${end}.pdf`, `${one ? one.fullName : title} · ${period}`)
      if (res === 'saved') toast('نزّل ملف PDF وانفتح واتساب، أرفق الملف بالمحادثة.')
    } catch {
      toast('تعذّر تجهيز ملف PDF. حاول مرة أخرى.', 'danger')
    } finally {
      setSharing(false)
    }
  }

  function month(back: 0 | 1) {
    const first = `${today.slice(0, 8)}01`
    if (!back) {
      setFrom(first)
      setTo(today)
      return
    }
    const last = addDays(first, -1)
    setFrom(`${last.slice(0, 8)}01`)
    setTo(last)
  }

  return (
    <>
      <div className="range-bar card">
        <label className="field"><span className="label">من يوم</span><input className="input" type="date" value={from} max={today} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
        <label className="field"><span className="label">إلى يوم</span><input className="input" type="date" value={to} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
        <label className="field">
          <span className="label">الموظف</span>
          <select className="input" value={one?.id ?? ''} onChange={(e) => setWho(e.target.value)}>
            <option value="">الكل</option>
            {inGroup.map((e) => <option key={e.id} value={e.id}>{e.fullName}</option>)}
          </select>
        </label>
        <Segmented<SheetChoice> label="الكشف" value={group} options={groupOptions} onChange={(g) => { setGroup(g); setWho('') }} />
        <div className="range-quick">
          <Button variant="secondary" onClick={() => month(0)}>هذا الشهر</Button>
          <Button variant="secondary" onClick={() => month(1)}>الشهر الماضي</Button>
        </div>
        <Button variant="primary" icon={<Printer size={17} />} disabled={!rows.length || !days.length} onClick={() => window.print()} className="range-print">طباعة الفترة</Button>
        <Button variant="secondary" busy={sharing} icon={<MessageCircle size={17} />} disabled={!rows.length || !days.length} onClick={() => void sendPdf()} className="range-pdf">إرسال PDF</Button>
      </div>

      {!days.length ? (
        <div className="empty card"><h3>الفترة طويلة</h3><p>اختر فترة سنة أو أقل.</p></div>
      ) : missing ? (
        <div className="empty card" role="status">
          {loaded ? (
            <>
              <h3>ما قدرنا نجيب هالفترة</h3>
              <p>الأقدم من 4 شهور بدها إنترنت.</p>
              <Button variant="secondary" onClick={() => setTries((n) => n + 1)}>حاول مرة أخرى</Button>
            </>
          ) : (
            <p>جاري جلب الفترة من الخادم…</p>
          )}
        </div>
      ) : !rows.length ? (
        <div className="empty card"><h3>ما في حدا بهالكشف</h3></div>
      ) : (
        <div className="card range-card">
          <p className="range-head">
            <b>{one ? one.fullName : 'كل الأسماء'}</b> <span className="num">{period}</span>
            {one && <span>حضور <b className="num">{rows[0]!.totals.present}</b> · غياب <b className="num">{rows[0]!.totals.absent}</b> · إجازة <b className="num">{rows[0]!.totals.leave}</b></span>}
          </p>
          {one ? (
            <table className="range">
              <thead><tr><th>اليوم</th><th>الحضور</th><th>الانصراف</th><th>الحالة</th></tr></thead>
              <tbody>
                {list.map((d) => (
                  <tr key={d.date} data-status={d.status}>
                    <th>
                      {/* Older than the device keeps: shown, not editable. */}
                      <button type="button" disabled={d.date < cacheFrom} onClick={() => onOpen(one, d.date)}>
                        <b>{formatWeekday(isoNoon(d.date))}</b> <small className="num">{shortDate(d.date)}</small>
                      </button>
                    </th>
                    <td className="num t-in">{d.inAt ? clock12(d.inAt) : '—'}</td>
                    <td className="num t-out">{d.outAt ? clock12(d.outAt) : '—'}</td>
                    <td>{dayLabel(d, data.scheduleOf(one)?.workDays) || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="range">
              <thead><tr><th>الموظف (اضغط للتفاصيل)</th><th>حضور</th><th>غياب</th><th>إجازة</th></tr></thead>
              <tbody>
                {rows.map(({ e, totals }) => (
                  <tr key={e.id}>
                    <th><button type="button" onClick={() => setWho(e.id)}><b>{e.fullName}</b></button></th>
                    <td className="num">{totals.present}</td>
                    <td className="num" data-bad={totals.absent > 0 || undefined}>{totals.absent}</td>
                    <td className="num">{totals.leave}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {rows.length > 0 && (
        <div className={`print-sheet landscape${groups.length > 1 ? ' att-compact' : ''}`} aria-hidden="true">
          <PeriodPrint groups={groups} name={one?.fullName} title={title} period={period} days={days} rows={rows} scheduleOf={data.scheduleOf} />
        </div>
      )}
    </>
  )
}

function PrintHead({ title, label }: { title: string; label: string }) {
  return (
    <header className="ps-head">
      <img src="/logo.webp" alt="" className="ps-logo" />
      <div className="ps-title">
        <b>{title}</b>
        <span className="num">{label}</span>
      </div>
      <div className="ps-date">طُبع: <span className="num">{stamp(new Date().toISOString())}</span></div>
    </header>
  )
}

const fromTo = (a: ISODate, b: ISODate) => `من ${describeDay(a).date} إلى ${describeDay(b).date}`

/**
 * On paper the period is the weekly sheet, week after week: the same head, table and signatures.
 * Everyone: a page per week. One person: their weeks under each other. The period's totals close it.
 */
function PeriodPrint({ groups, name, title, period, days, rows, scheduleOf }: {
  groups: SheetGroup[]
  name?: string
  title: string
  period: string
  days: ISODate[]
  rows: WeekRow[]
  scheduleOf(e: Employee): Schedule | undefined
}) {
  const inGroup = (g: SheetGroup) => rows.filter((r) => groupOf(scheduleOf(r.e)?.name) === g)
  const weeks = weeksOf(days).flatMap((week) => {
    const inWeek = new Set(week)
    const tables: SheetTable[] = groups.map((g) => ({
      g,
      days: week.filter((d) => isColumn(d, g)),
      rows: inGroup(g).map(({ e, results }) => {
        const own = results.filter((r) => inWeek.has(r.date))
        return { e, results: own.filter((r) => isColumn(r.date, g)), totals: weekTotals(own) }
      }),
    })).filter((t) => t.rows.length && t.days.length)
    // Every day of the period is on paper, with or without scans.
    const columns = week.filter((d) => tables.some((t) => t.days.includes(d)))
    return tables.length ? [{ columns, tables }] : []
  })
  const totals = groups.filter((g) => inGroup(g).length).map((g) => (
    <Fragment key={g}>
    {groupHeading[g] && <h2 className="att-group">{groupHeading[g]}</h2>}
    <table className="att-print">
      <thead><tr><th>الموظف</th><th>أيام الحضور</th><th>الغياب</th><th>الإجازة</th></tr></thead>
      <tbody>
        {inGroup(g).map(({ e, totals: t }) => (
          <tr key={e.id}><td className="ap-name">{e.fullName}</td><td className="num">{t.present}</td><td className="num">{t.absent}</td><td className="num">{t.leave}</td></tr>
        ))}
      </tbody>
    </table>
    </Fragment>
  ))
  const sheet = (tables: SheetTable[]) => tables.map((t) => <WeekTable key={t.g} g={t.g} days={t.days} rows={t.rows} scheduleOf={scheduleOf} />)
  if (name) {
    return (
      <>
        <PrintHead title={`كشف حضور وانصراف: ${name}`} label={period} />
        {weeks.map((w) => <Fragment key={w.columns[0]}>{sheet(w.tables)}</Fragment>)}
        {totals}
        <SignFooter />
      </>
    )
  }
  return (
    <>
      {weeks.map((w) => (
        <section key={w.columns[0]} className="ps-page">
          <PrintHead title={title} label={fromTo(w.columns[0]!, w.columns[w.columns.length - 1]!)} />
          {sheet(w.tables)}
          <SignFooter />
        </section>
      ))}
      {weeks.length > 1 && (
        <section className="ps-page">
          <PrintHead title={`مجموع الفترة · ${title}`} label={period} />
          {totals}
          <SignFooter />
        </section>
      )}
    </>
  )
}
