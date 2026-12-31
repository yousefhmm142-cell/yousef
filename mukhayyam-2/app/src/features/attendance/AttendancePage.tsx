import { CountUp } from '../../ui/fx/CountUp'
import { Skeleton } from '../../ui/fx/Skeleton'
import { ChevronLeft,ChevronRight,Clock3,MessageCircle,Printer,UserCheck,UserX,Users } from 'lucide-react'
import { SignFooter } from '../sheets/signers'
import { useEffect,useState } from 'react'
import { useSearchParams } from 'react-router'
import { addDays,describeDay,isoNoon,type ISODate } from '../../lib/dates'
import { formatWeekday } from '../../lib/format'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { sendSheetOnWhatsApp } from '../../lib/sheetPdf'
import type { Employee } from '../../types'
import { Segmented } from '../../ui/form'
import { Avatar,Button,Pill } from '../../ui/primitives'
import { useEmployee } from '../../auth/AuthProvider'
import { isManagerRole } from '../../types'
import { useConfirm } from '../../ui/Confirm'
import { useToast } from '../../ui/Toast'
import { stamp } from '../sheets/ui'
import {
refreshAttendance,fillAttendanceWeek
} from './repo'
import {
leaveLabel,
presentStatuses,
statusLabel,weekDays,
dayLabel,groupOptions,isColumn,sheetGroups,sheetName,type SheetChoice,
weekTotals,
type DayResult,
type DayStatus,type Schedule
} from './rules'
import { sheetPeople,statusTone,useAttendanceData,type Data } from './attendanceData'
import { DayDialog } from './DayDialog'
import { InOut } from './InOut'
import { RangeSheet } from './RangeSheet'
import { WeekTable, type SheetTable } from './WeekTable'
import { SheetAndPhones } from './SheetAndPhones'

type Tab = 'today' | 'week' | 'range' | 'sheet'
const tabs = [
  { value: 'today', label: 'اليوم' },
  { value: 'week', label: 'الكشف الأسبوعي' },
  { value: 'range', label: 'فرز فترة' },
  { value: 'sheet', label: 'ورقة الـQR والجوالات' },
] as const


export function AttendancePage() {
  useDocumentTitle('الحضور والانصراف')
  const [params, setParams] = useSearchParams()
  const tab: Tab = (['week', 'range', 'sheet'] as const).find((t) => t === params.get('tab')) ?? 'today'
  const data = useAttendanceData()
  const [open, setOpen] = useState<{ employee: Employee; date: ISODate } | null>(null)

  useEffect(() => {
    void refreshAttendance()
    const id = window.setInterval(() => document.visibilityState === 'visible' && void refreshAttendance(), 20_000)
    return () => window.clearInterval(id)
  }, [])

  return (
    <div className="report-page attendance">
      <header className="ph">
        <div>
          <h1>الحضور والانصراف</h1>
          <p className="muted">من تصوير ورقة الـQR في المكتب، بتوقيت الخادم.</p>
        </div>
        <Segmented<Tab> label="القسم" value={tab} options={tabs} onChange={(t) => setParams(t === 'today' ? {} : { tab: t }, { replace: true })} />
      </header>
      {!data.ready ? (
        <Skeleton kind="cards" />
      ) : tab === 'today' ? (
        <TodayBoard data={data} onOpen={(employee) => setOpen({ employee, date: data.today })} />
      ) : tab === 'week' ? (
        <WeekSheet data={data} onOpen={(employee, date) => setOpen({ employee, date })} />
      ) : tab === 'range' ? (
        <RangeSheet onOpen={(employee, date) => setOpen({ employee, date })} />
      ) : (
        <SheetAndPhones people={data.people} />
      )}
      {open && <DayDialog employee={open.employee} date={open.date} data={data} onClose={() => setOpen(null)} />}
    </div>
  )
}


function TodayBoard({ data, onOpen }: { data: Data; onOpen(e: Employee): void }) {
  const rows = data.people.map((e) => ({ e, d: data.day(e, data.today) })).filter((r): r is { e: Employee; d: DayResult } => !!r.d)
  const count = (pred: (d: DayResult) => boolean) => rows.filter((r) => pred(r.d)).length
  const present = count((d) => presentStatuses.includes(d.status))
  const working = count((d) => d.status === 'working')
  // Someone on leave or with a permission did not come in either.
  const onLeave = count((d) => d.status === 'leave')
  const missing = count((d) => d.status === 'absent' || d.status === 'pending' || d.status === 'leave')
  const left = count((d) => !!d.outAt && d.status !== 'working')
  const order: DayStatus[] = ['absent', 'pending', 'late', 'working', 'no_out', 'present', 'leave', 'holiday', 'off', 'future']
  rows.sort((a, b) => order.indexOf(a.d.status) - order.indexOf(b.d.status) || a.e.fullName.localeCompare(b.e.fullName, 'ar'))
  const { weekday, date } = describeDay(data.today)

  return (
    <>
      <div className="kpis">
        <div className="kpi hero">
          <div className="kpi-label"><span className="kpi-ico"><UserCheck size={16} /></span>حضروا اليوم</div>
          <div className="kpi-value num"><CountUp value={present} /><small>من {rows.length}</small></div>
          <div className="kpi-sub">{weekday} · <span className="num">{date}</span></div>
        </div>
        <div className="kpi glass">
          <div className="kpi-label"><span className="kpi-ico"><Clock3 size={16} /></span>في الدوام الآن</div>
          <div className="kpi-value num"><CountUp value={working} /></div>
          <div className="kpi-sub">حضروا ولم ينصرفوا بعد</div>
        </div>
        <div className="kpi glass" data-tone={missing ? 'danger' : undefined}>
          <div className="kpi-label"><span className="kpi-ico"><UserX size={16} /></span>لم يحضروا</div>
          <div className="kpi-value num"><CountUp value={missing} /></div>
          <div className="kpi-sub">{onLeave ? `منهم ${onLeave} بإذن أو إجازة · ` : ''}يصير «غائب» بعد الساعة 10:00 ص</div>
        </div>
        <div className="kpi glass">
          <div className="kpi-label"><span className="kpi-ico"><Users size={16} /></span>انصرفوا</div>
          <div className="kpi-value num"><CountUp value={left} /></div>
          <div className="kpi-sub">سجّلوا الانصراف</div>
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="empty card"><h3>لا أحد يسجّل حضوره بعد</h3><p>من الإعدادات: فعّل «يسجّل حضوره» للموظف وأعطه رمز الحضور.</p></div>
      ) : (
        <ul className="att-list">
          {rows.map(({ e, d }) => (
            <li key={e.id}>
              <button type="button" className="att-row card" onClick={() => onOpen(e)}>
                <Avatar name={e.fullName} size={38} />
                <span className="att-name">
                  <b>{e.fullName}</b>
                  <small>{[e.jobTitle, data.scheduleOf(e)?.name].filter(Boolean).join(' · ')}</small>
                </span>
                {d.inAt && <span className="att-times"><InOut inAt={d.inAt} outAt={d.outAt} /></span>}
                <span className="att-tags">
                  <Pill tone={statusTone[d.status]}>{d.status === 'leave' && d.leave ? leaveLabel[d.leave.type] : statusLabel[d.status]}</Pill>
                  {d.status === 'leave' && d.leave?.notes && <small className="wk-why">{d.leave.notes}</small>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

function WeekSheet({ data, onOpen }: { data: Data; onOpen(e: Employee, date: ISODate): void }) {
  const me=useEmployee(), confirmFill=useConfirm()
  const [filling,setFilling]=useState(false)
  const [anchor, setAnchor] = useState(data.today)
  const [sharing, setSharing] = useState(false)
  const toast = useToast()
  const all = weekDays(anchor)
  // One table per group (staff, generation site, «بطالة»); «الكل» shows and prints them one under the other.
  const [group, setGroup] = useState<SheetChoice>('all')
  const tables: SheetTable[] = sheetGroups(group).map((g) => ({
    g,
    days: all.filter((d) => isColumn(d, g)),
    rows: sheetPeople(data, g).map((e) => {
      const week = all.map((d) => data.day(e, d)).filter((x): x is DayResult => !!x)
      return { e, results: week.filter((r) => isColumn(r.date, g)), totals: weekTotals(week) }
    }),
  })).filter((t) => t.rows.length)
  const people = tables.flatMap((t) => t.rows.map((r) => r.e.id))
  const last = tables.some((t) => t.g !== 'staff') ? all[6]! : all[5]!
  const label = `${describeDay(all[0]!).date} ← ${describeDay(last).date}`
  const sheetTitle = `${sheetName(group)} الأسبوعي · مخيم (2)`
  const thisWeek = all.includes(data.today)

  async function fillWeek() {
    if(!await confirmFill({title:'تعبئة الفراغات في هالأسبوع؟',message:'تسجيل يدوي تقديري: دوام المكتب حضور بين 7:30 و9:00 وانصراف بين 3:30 و4:30، وموقع التوليد وأصحاب الورديات بأوقات ورديتهم المعتادة من سجلاتهم. لحد اليوم فقط، حسب أيام دوام كل واحد، والجمعة لموقع التوليد بس، بدون الإجازات والعطل. المسح والأوقات المكتوبة بتبقى زي ما هي. الكشف المعروض فقط.',confirmLabel:'تأكيد التعبئة'}))return
    setFilling(true)
    try {const n=await fillAttendanceWeek(all[0]!,people);toast(`انضاف ${n} تسجيل يدوي`)}catch{toast('تعذّرت التعبئة؛ ما غيّرنا السجلات الموجودة','danger')}finally{setFilling(false)}
  }

  async function whatsapp() {
    const el = document.querySelector<HTMLElement>('.print-sheet')
    if (!el) return
    setSharing(true)
    try {
      const title = `${sheetTitle} · ${label}`
      const res = await sendSheetOnWhatsApp(el, `كشف الحضور ${all[0]} - ${last}.pdf`, title)
      if (res === 'saved') toast('نزّل ملف PDF وانفتح واتساب، أرفق الملف بالمحادثة.')
    } catch {
      toast('تعذّر تجهيز ملف PDF. حاول مرة أخرى.', 'danger')
    } finally {
      setSharing(false)
    }
  }

  return (
    <>
      <div className="week-bar card">
        <button type="button" className="icon-btn" aria-label="الأسبوع السابق" onClick={() => setAnchor(addDays(all[0]!, -7))}><ChevronRight size={18} /></button>
        <div className="week-label">
          <b>{thisWeek ? 'هذا الأسبوع' : 'الأسبوع'}</b>
          <span className="num">{label}</span>
        </div>
        <button type="button" className="icon-btn" aria-label="الأسبوع التالي" disabled={thisWeek} onClick={() => setAnchor(addDays(all[0]!, 7))}><ChevronLeft size={18} /></button>
        <Segmented<SheetChoice> label="الكشف" value={group} options={groupOptions} onChange={setGroup} />
        <Button variant="secondary" icon={<Printer size={17} />} onClick={() => window.print()} className="week-print">{group === 'all' ? 'طباعة كشف الكل' : 'طباعة الكشف'}</Button>
        {isManagerRole(me.role) && <Button variant="primary" busy={filling} disabled={!data.ready || !people.length} onClick={()=>void fillWeek()}>تعبئة فراغات الأسبوع</Button>}
        <Button variant="secondary" busy={sharing} icon={<MessageCircle size={17} />} onClick={() => void whatsapp()}>إرسال واتساب (PDF)</Button>
      </div>

      {tables.map(({ g, days, rows }) => (
      <div key={g} className="card week-card">
        <div className="week-scroll">
          <table className="week">
            <thead>
              <tr>
                <th className="week-person">الموظف</th>
                {days.map((d) => (
                  <th key={d} data-today={d === data.today || undefined}>
                    {formatWeekday(isoNoon(d))}
                    <small className="num">{describeDay(d).date.replace(/ \d{4}$/, '')}</small>
                  </th>
                ))}
                <th>حضور</th>
                <th>غياب</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ e, results, totals }) => (
                <tr key={e.id}>
                  <th className="week-person">
                    <b>{e.fullName}</b>
                    <small>{[e.jobTitle, data.scheduleOf(e)?.name].filter(Boolean).join(' · ')}</small>
                  </th>
                  {results.map((d) => (
                    <td key={d.date} data-status={d.status}>
                      <button type="button" className="week-cell" onClick={() => onOpen(e, d.date)} disabled={d.status === 'future'}>
                        {d.inAt ? (
                          <>
                            <InOut inAt={d.inAt} outAt={d.outAt} />
                            {!d.outAt && <small className="wk-open">{d.status === 'working' ? 'في الدوام' : 'لم ينصرف'}</small>}
                          </>
                        ) : (
                          <span className={`week-mark ${d.status}`}>{dayLabel(d, data.scheduleOf(e)?.workDays)}{d.status === 'leave' && d.leave?.notes && <small className="wk-why">{d.leave.notes}</small>}</span>
                        )}
                      </button>
                    </td>
                  ))}
                  <td className="num total">{totals.present}</td>
                  <td className="num total" data-bad={totals.absent > 0 || undefined}>{totals.absent}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      ))}
      {!tables.length && <div className="empty card"><h3>ما في حدا بهالكشف</h3></div>}
      <WeekPrint tables={tables} label={label} title={sheetTitle} scheduleOf={data.scheduleOf} />
    </>
  )
}

/** The weekly sheet on paper (landscape), shown only when printing. */
function WeekPrint({ tables, label, title, scheduleOf }: {
  title: string
  tables: SheetTable[]
  label: string
  scheduleOf(e: Employee): Schedule | undefined
}) {
  return (
    <div className={`print-sheet landscape${tables.length > 1 ? ' att-compact' : ''}`} aria-hidden="true">
      <header className="ps-head">
        <img src="/logo.webp" alt="" className="ps-logo" />
        <div className="ps-title">
          <b>{title}</b>
          <span className="num">{label}</span>
        </div>
        <div className="ps-date">طُبع: <span className="num">{stamp(new Date().toISOString())}</span></div>
      </header>
      {tables.map((t) => <WeekTable key={t.g} g={t.g} days={t.days} rows={t.rows} scheduleOf={scheduleOf} />)}
      <SignFooter />
    </div>
  )
}
