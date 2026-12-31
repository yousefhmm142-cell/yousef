import { Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import { isDemo } from '../../config'
import { addDays, describeDay, isoNoon, todayISO, type ISODate } from '../../lib/dates'
import { clock12, formatWeekday } from '../../lib/format'
import type { Employee } from '../../types'
import { Segmented } from '../../ui/form'
import { Button } from '../../ui/primitives'
import { SignFooter } from '../sheets/signers'
import { stamp } from '../sheets/ui'
import { useAttendanceData, type OlderRows } from './attendanceData'
import { InOut } from './InOut'
import { chunk, dayMark, rangeDays } from './range'
import { CACHE_DAYS, fetchAttendanceRange } from './repo'
import { leaveLabel, statusLabel, weekdayOf, weekTotals, type DayResult } from './rules'

/** Working days that fit across one landscape page. */
const PER_PAGE = 27
/** Up to this many days the printed cells carry the times; beyond it one letter each. */
const WITH_TIMES = 10

interface Row {
  e: Employee
  results: DayResult[]
  totals: ReturnType<typeof weekTotals>
}

const statusText = (d: DayResult) => (d.status === 'leave' && d.leave ? leaveLabel[d.leave.type] : statusLabel[d.status])
const shortDate = (d: ISODate) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`

/** Attendance over any period the manager picks, on screen and on paper. */
export function RangeSheet({ onOpen }: { onOpen(e: Employee, date: ISODate): void }) {
  const today = todayISO()
  const [from, setFrom] = useState<ISODate>(() => `${today.slice(0, 8)}01`)
  const [to, setTo] = useState<ISODate>(today)
  const [group, setGroup] = useState<'staff' | 'idle'>('staff')
  const [who, setWho] = useState('')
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

  const isIdle = (e: Employee) => (data.scheduleOf(e)?.name ?? '').includes('بطالة')
  const inGroup = data.people.filter((e) => (group === 'idle') === isIdle(e))
  const one = inGroup.find((e) => e.id === who)
  const rows: Row[] = missing
    ? []
    : (one ? [one] : inGroup).map((e) => {
        const results = days.map((d) => data.day(e, d)).filter((x): x is DayResult => !!x)
        return { e, results, totals: weekTotals(results) }
      })
  // Friday is not a column; it shows for one person only when they actually came.
  const columns = days.filter((d) => weekdayOf(d) !== 5)
  const list = one ? (rows[0]?.results ?? []).filter((d) => d.status !== 'future' && (weekdayOf(d.date) !== 5 || d.inAt)) : []
  const period = start && end ? `من ${describeDay(start).date} إلى ${describeDay(end).date}` : ''
  const title = `${group === 'idle' ? 'كشف حضور وغياب البطالة' : 'كشف الحضور والغياب للموظفين'} · مخيم (2)`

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
        <Segmented<'staff' | 'idle'> label="الكشف" value={group} options={[{ value: 'staff', label: 'الموظفون' }, { value: 'idle', label: 'البطالة' }]} onChange={(g) => { setGroup(g); setWho('') }} />
        <div className="range-quick">
          <Button variant="secondary" onClick={() => month(0)}>هذا الشهر</Button>
          <Button variant="secondary" onClick={() => month(1)}>الشهر الماضي</Button>
        </div>
        <Button variant="primary" icon={<Printer size={17} />} disabled={!rows.length || !days.length} onClick={() => window.print()} className="range-print">طباعة الفترة</Button>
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
                    <td>{statusText(d)}</td>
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
        <div className={one ? 'print-sheet' : 'print-sheet landscape'} aria-hidden="true">
          <header className="ps-head">
            <img src="/logo.webp" alt="" className="ps-logo" />
            <div className="ps-title">
              <b>{one ? `كشف حضور وغياب: ${one.fullName}` : title}</b>
              <span className="num">{period}</span>
            </div>
            <div className="ps-date">طُبع: <span className="num">{stamp(new Date().toISOString())}</span></div>
          </header>
          {one ? <PersonPrint list={list} totals={rows[0]!.totals} /> : <GroupPrint columns={columns} rows={rows} />}
          <SignFooter />
        </div>
      )}
    </>
  )
}

/** One person: a line per day with the times. */
function PersonPrint({ list, totals }: { list: DayResult[]; totals: Row['totals'] }) {
  return (
    <>
      <table className="att-print att-person">
        <thead><tr><th>اليوم</th><th>التاريخ</th><th>الحضور</th><th>الانصراف</th><th>الحالة</th></tr></thead>
        <tbody>
          {list.map((d) => (
            <tr key={d.date}>
              <td>{formatWeekday(isoNoon(d.date))}</td>
              <td className="num">{describeDay(d.date).date}</td>
              <td className="num">{d.inAt && <span className="inout"><b className="t-in">{clock12(d.inAt)}</b></span>}</td>
              <td className="num">{d.outAt && <span className="inout"><b className="t-out">{clock12(d.outAt)}</b></span>}</td>
              <td>{statusText(d)}{d.status === 'leave' && d.leave?.notes && <small className="ap-why">{d.leave.notes}</small>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="ps-sum">أيام الحضور: <b className="num">{totals.present}</b> · الغياب: <b className="num">{totals.absent}</b> · الإجازة: <b className="num">{totals.leave}</b></p>
    </>
  )
}

/** Everyone: names down, days across, as many pages as the period needs, then the totals. */
function GroupPrint({ columns, rows }: { columns: ISODate[]; rows: Row[] }) {
  const pages = chunk(columns, PER_PAGE)
  const times = columns.length <= WITH_TIMES
  return (
    <>
      {pages.map((days) => (
        <table key={days[0]} className="att-print att-range">
          <colgroup>
            <col style={{ width: '3%' }} />
            <col style={{ width: '16%' }} />
            {days.map((d) => <col key={d} style={{ width: `${68 / days.length}%` }} />)}
            {pages.length === 1 && <><col style={{ width: '4.5%' }} /><col style={{ width: '4.5%' }} /><col style={{ width: '4%' }} /></>}
          </colgroup>
          <thead>
            <tr>
              <th>م</th>
              <th>الموظف</th>
              {days.map((d) => <th key={d}>{times && <>{formatWeekday(isoNoon(d))}<br /></>}<span className="num">{shortDate(d)}</span></th>)}
              {pages.length === 1 && <><th>حضور</th><th>غياب</th><th>إجازة</th></>}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ e, results, totals }, n) => {
              const byDate = new Map(results.map((r) => [r.date, r]))
              return (
                <tr key={e.id}>
                  <td className="num">{n + 1}</td>
                  <td className="ap-name">{e.fullName}</td>
                  {days.map((date) => {
                    const d = byDate.get(date)
                    return <td key={date}>{!d ? '' : times && d.inAt ? <InOut inAt={d.inAt} outAt={d.outAt} /> : times ? statusText(d) : dayMark[d.status]}</td>
                  })}
                  {pages.length === 1 && <><td className="num">{totals.present}</td><td className="num">{totals.absent}</td><td className="num">{totals.leave}</td></>}
                </tr>
              )
            })}
          </tbody>
        </table>
      ))}
      {pages.length > 1 && (
        <table className="att-print att-totals">
          <thead><tr><th>الموظف</th><th>أيام الحضور</th><th>الغياب</th><th>الإجازة</th></tr></thead>
          <tbody>
            {rows.map(({ e, totals }) => (
              <tr key={e.id}><td className="ap-name">{e.fullName}</td><td className="num">{totals.present}</td><td className="num">{totals.absent}</td><td className="num">{totals.leave}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      {!times && <p className="ps-sum">ح = حاضر · غ = غائب · إ = إجازة أو إذن · ع = عطلة رسمية · – = لا دوام</p>}
    </>
  )
}
