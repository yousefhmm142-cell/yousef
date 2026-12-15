import { ScrollTable } from '../../ui/ScrollTable'
import { Skeleton } from '../../ui/fx/Skeleton'
import { useLiveQuery } from 'dexie-react-hooks'
import { SignFooter } from '../sheets/signers'
import { ChevronLeft, ChevronRight, FileSpreadsheet, Printer, ScrollText } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { db } from '../../data/db'
import { addDays, describeDay, todayISO, type ISODate } from '../../lib/dates'
import { formatAmount } from '../../lib/numbers'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { useNow } from '../../lib/useNow'
import { Segmented } from '../../ui/form'
import { Button } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { useViewDay } from '../../lib/viewDay'
import { refreshAttendance } from '../attendance/repo'
import { gazaTime, toMinutes, weekStart } from '../attendance/rules'
import { stamp } from '../sheets/ui'
import { RangeFilter, rangeDays } from '../sheets/RangeFilter'
import { refreshTasks } from '../tasks/repo'
import { dailyWork, useSealWork } from '../tasks/sealWork'
import { buildReport, compareSection, dailySeries, daysOf, periodMetrics, type Cell, type Section } from './build'
import { TrendChart } from './TrendChart'
import { downloadExcel } from './excel'

type Period = 'week' | 'month' | 'range'
const periods = [
  { value: 'week', label: 'أسبوعي' },
  { value: 'month', label: 'شهري' },
  { value: 'range', label: 'من تاريخ لتاريخ' },
] as const

const monthStart = (d: ISODate) => `${d.slice(0, 8)}01`
const monthEnd = (d: ISODate) => {
  const [y, m] = d.split('-').map(Number)
  return new Date(Date.UTC(y!, m!, 0)).toISOString().slice(0, 10)
}
const monthName = (d: ISODate) => new Intl.DateTimeFormat('ar-EG-u-nu-latn-ca-gregory', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T12:00:00Z`))

/** Weekly or monthly summary of everything, on screen, in Excel and on paper. */
export function ReportsPage() {
  useDocumentTitle('التقارير')
  const toast = useToast()
  const navigate = useNavigate()
  const today = todayISO()
  const now = useNow(60_000)
  const [params] = useSearchParams()
  const asked = /^\d{4}-\d{2}-\d{2}$/.test(params.get('from') ?? '') && /^\d{4}-\d{2}-\d{2}$/.test(params.get('to') ?? '')
  const [period, setPeriod] = useState<Period>(asked ? 'range' : 'week')
  const [rangeFrom, setRangeFrom] = useState<ISODate>(asked ? params.get('from')! : addDays(todayISO(), -6))
  const [rangeTo, setRangeTo] = useState<ISODate>(asked ? params.get('to')! : todayISO())
  // Opens on the day being looked at on the other pages, not always on today.
  const viewDay = useViewDay()
  const [anchor, setAnchor] = useState(viewDay)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void refreshTasks()
    void refreshAttendance()
  }, [])

  const [rawFrom, rawTo] = rangeFrom <= rangeTo ? [rangeFrom, rangeTo] : [rangeTo, rangeFrom]
  // A very long range would make the page crawl: it stops at one year.
  const rangeEnd = rangeDays(rawFrom, rawTo) > 366 ? addDays(rawFrom, 365) : rawTo
  const from = period === 'week' ? weekStart(anchor) : period === 'month' ? monthStart(anchor) : rawFrom
  const to = period === 'week' ? addDays(weekStart(anchor), 6) : period === 'month' ? monthEnd(anchor) : rangeEnd
  const label = period === 'week' ? `الأسبوع ${describeDay(from).date} ← ${describeDay(to).date}` : period === 'month' ? `شهر ${monthName(from)}` : `من ${describeDay(from).date} ← ${describeDay(to).date} (${rangeDays(from, to)} يوم)`
  const isCurrent = today >= from && today <= to

  const data = useLiveQuery(async () => {
    const [reports, sheets, tasks, punches, leaves, holidays, employees, schedules, generators, fuelTypes, zones, taskTypes] = await Promise.all([
      db.siteReports.toArray(), db.distributionSheets.toArray(), db.tasks.toArray(), db.punches.toArray(), db.leaves.toArray(), db.holidays.toArray(),
      db.employees.toArray(), db.schedules.toArray(), db.generators.toArray(), db.fuelTypes.toArray(), db.zones.toArray(), db.taskTypes.toArray(),
    ])
    return { reports, sheets, tasks, punches, leaves, holidays, employees, schedules, generators, fuelTypes, zones, taskTypes }
  }, [])

  // Seal work counts as finished tasks of the technician.
  const sealNames = useMemo(() => (data ? new Map(data.employees.map((e) => [e.id, e.fullName] as [string, string])) : undefined), [data])
  const sealFrom=period==='week'?addDays(from,-7):period==='month'?monthStart(addDays(from,-1)):addDays(from,-rangeDays(from,to))
  const sealLines = useSealWork(sealFrom, to, sealNames)
  const sections = useMemo(() => {
    if (!data) return null
    const sw = dailyWork(data.tasks,sealLines, data.taskTypes)
    const main = buildReport({ ...data, tasks: sw.tasks, taskTypes: sw.types, from, to, today, nowMin: toMinutes(gazaTime(now.toISOString())) })
    // The same figures for the period just before, set side by side.
    // A period still running is set against the same number of days at the start of the one before.
    const prevFrom = period === 'week' ? addDays(from, -7) : period === 'month' ? monthStart(addDays(from, -1)) : addDays(from, -rangeDays(from, to))
    const running = today >= from && today < to
    const upTo = running ? today : to
    const elapsed = daysOf(from, upTo).length
    const prevTo = running ? (addDays(prevFrom, elapsed - 1) < from ? addDays(prevFrom, elapsed - 1) : addDays(from, -1)) : addDays(from, -1)
    const first = running ? ` (أول ${elapsed} ${elapsed === 1 ? 'يوم' : elapsed <= 10 ? 'أيام' : 'يوم'})` : ''
    const cmp = compareSection(periodMetrics({ ...data, tasks:sw.tasks, from, to: upTo }), periodMetrics({ ...data, tasks:sw.tasks, from: prevFrom, to: prevTo }), {
      now: (period === 'week' ? 'هالأسبوع' : period === 'month' ? 'هالشهر' : 'الفترة المحددة') + (running ? ' لهلأ' : ''),
      before: (period === 'week' ? 'الأسبوع اللي قبله' : period === 'month' ? `شهر ${monthName(prevFrom)}` : `الفترة اللي قبلها (${rangeDays(prevFrom, addDays(from, -1))} يوم)`) + first,
    })
    return [cmp, ...main]
  }, [data, sealLines, from, to, today, now, period])
  const trends = useMemo(() => (data ? dailySeries({ from, to, today, reports: data.reports, tasks: dailyWork(data.tasks,sealLines,data.taskTypes).tasks }) : null), [data, sealLines, from, to, today])

  async function excel() {
    if (!sections) return
    setBusy(true)
    try {
      await downloadExcel(sections, `نظام مخيم 2 · ${label}`, `mukhayyam2-report-${from}-${to}.xlsx`)
      toast('نُزّل ملف Excel')
    } catch {
      toast('تعذّر تجهيز الملف', 'danger')
    } finally {
      setBusy(false)
    }
  }

  const move = (dir: -1 | 1) => period !== 'range' && setAnchor(period === 'week' ? addDays(from, 7 * dir) : addDays(dir < 0 ? from : to, dir))

  return (
    <div className="report-page reports">
      <header className="ph">
        <div>
          <h1>التقارير</h1>
          <p className="muted">ملخص المحروقات والمولدات والتوزيع والمهام والحضور لأي أسبوع أو شهر أو فترة بتحددها.</p>
        </div>
        <Segmented<Period> label="الفترة" value={period} options={periods} onChange={setPeriod} />
      </header>

      {period === 'range' && <RangeFilter allowAll={false} from={rawFrom} to={rawTo} onChange={(f, t) => { if (f) setRangeFrom(f); if (t) setRangeTo(t) }} />}
      <div className="week-bar card">
        {period !== 'range' && <button type="button" className="icon-btn" aria-label="الفترة السابقة" onClick={() => move(-1)}><ChevronRight size={18} /></button>}
        <div className="week-label">
          <b>{period === 'range' ? 'الفترة المحددة' : isCurrent ? (period === 'week' ? 'هذا الأسبوع' : 'هذا الشهر') : period === 'week' ? 'الأسبوع' : 'الشهر'}</b>
          <span className="num">{label}</span>
        </div>
        {period !== 'range' && <button type="button" className="icon-btn" aria-label="الفترة التالية" disabled={isCurrent} onClick={() => move(1)}><ChevronLeft size={18} /></button>}
        <div className="ph-actions">
          <Button variant="secondary" icon={<ScrollText size={17} />} onClick={() => navigate('/tasks/seal-work')}>كشف أعمال الأختام</Button>
          <Button variant="secondary" icon={<Printer size={17} />} onClick={() => window.print()}>طباعة / PDF</Button>
          <Button variant="primary" icon={<FileSpreadsheet size={17} />} busy={busy} disabled={!sections} onClick={() => void excel()}>Excel</Button>
        </div>
      </div>

      {trends && (
        <div className="trends">
          <TrendChart title="استهلاك السولار باليوم" unit="لتر" points={trends.consumption} empty="ما في تقارير توليد بهالفترة." />
          <TrendChart title="المهام اللي خلصت باليوم" unit="مهمة" points={trends.tasksDone} empty="ما في مهام خلصت بهالفترة." />
        </div>
      )}

      {!sections ? (
        <Skeleton kind="table" />
      ) : (
        sections.map((s) => <SectionCard key={s.key} section={s} />)
      )}

      {sections && (
        <div className="print-sheet landscape report-print" aria-hidden="true">
          <header className="ps-head">
            <img src="/logo.webp" alt="" className="ps-logo" />
            <div className="ps-title">
              <b>تقرير مخيم (2) · {period === 'week' ? 'أسبوعي' : period === 'month' ? 'شهري' : 'فترة محددة'}</b>
              <span className="num">{label}</span>
            </div>
            <div className="ps-date">طُبع: <span className="num">{stamp(new Date().toISOString())}</span></div>
          </header>
          {sections.map((s) => (
            <div key={s.key} className="rp-block">
              <h2>{s.title}</h2>
              <ReportTable section={s} />
            </div>
          ))}
          <SignFooter />
        </div>
      )}
    </div>
  )
}

const show = (c: Cell) => (c === null || c === '' ? '—' : typeof c === 'number' ? formatAmount(c) : /^\d{4}-\d{2}-\d{2}$/.test(c) ? describeDay(c).date.replace(/ \d{4}$/, '') : c)

export function ReportTable({ section }: { section: Section }) {
  return (
    <table className="tbl">
      <thead>
        <tr>{section.columns.map((c, i) => <th key={i} className={i === 0 ? 'l' : undefined}>{c}</th>)}</tr>
      </thead>
      <tbody>
        {section.rows.map((r, i) => (
          <tr key={i}>{r.map((c, j) => <td key={j} className={j === 0 ? 'l' : 'num'} data-label={section.columns[j]}>{show(c)}</td>)}</tr>
        ))}
      </tbody>
      {section.total && (
        <tfoot>
          <tr>{section.total.map((c, j) => <td key={j} className={j === 0 ? 'l' : 'num'} data-label={section.columns[j]}>{show(c)}</td>)}</tr>
        </tfoot>
      )}
    </table>
  )
}

function SectionCard({ section }: { section: Section }) {
  return (
    <section className="card">
      <div className="card-h">
        <h2>{section.title}</h2>
        {section.note && <span className="meta">{section.note}</span>}
      </div>
      {section.rows.length === 0 ? (
        <p className="card-empty">لا بيانات في هذه الفترة.</p>
      ) : (
        <ScrollTable label={section.title}><ReportTable section={section} /></ScrollTable>
      )}
    </section>
  )
}
