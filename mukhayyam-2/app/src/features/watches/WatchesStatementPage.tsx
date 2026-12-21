import { ArrowRight, FileSpreadsheet, Printer } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { addDays, describeDay, todayISO, toISODate, type ISODate } from '../../lib/dates'
import { formatPhone } from '../../lib/phone'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { Chip } from '../../ui/form'
import { Button } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { useEmployeeNames } from '../generation/repo'
import type { Section } from '../reports/build'
import { downloadExcel } from '../reports/excel'
import { RangeFilter } from '../sheets/RangeFilter'
import { PURPOSES, STATUS_LABEL, purposeLabel, readingDiff, watchStatement, type WatchPurpose, type WatchStatus } from './model'
import { useWatches } from './repo'

const timeFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Gaza' })

/** The statement of the watches received in a period (a week, a month, or any dates), to look at, print or take to Excel. */
export function WatchesStatementPage() {
  useDocumentTitle('كشف الساعات')
  const toast = useToast()
  const navigate = useNavigate()
  const names = useEmployeeNames()
  const list = useWatches()
  const today = todayISO()
  const [from, setFrom] = useState<ISODate | ''>(addDays(today, -6))
  const [to, setTo] = useState<ISODate | ''>(today)
  const [purpose, setPurpose] = useState<WatchPurpose | 'all'>('all')
  const [status, setStatus] = useState<WatchStatus | 'all'>('all')
  const [busy, setBusy] = useState(false)
  const st = useMemo(() => watchStatement(list ?? [], { from, to, purpose, status }), [list, from, to, purpose, status])

  const dayOf = (iso: string) => { const d = describeDay(toISODate(new Date(iso))); return `${d.weekday} ${d.date}` }
  const timeOf = (iso: string | null) => (iso ? timeFmt.format(new Date(iso)) : '')
  const who = (id: string | null) => (id ? names.get(id) ?? '' : '')
  const period = from && to ? `من ${dayOf(from)} إلى ${dayOf(to)}` : from ? `من ${dayOf(from)}` : to ? `حتى ${dayOf(to)}` : 'كل الفترات'

  async function excel() {
    setBusy(true)
    try {
      const section: Section = {
        key: 'watches',
        title: `كشف الساعات · ${period}`,
        columns: ['#', 'اليوم والتاريخ', 'الوقت', 'الزبون', 'الجوال', 'المنطقة', 'الطبلون', 'رقم الساعة', 'السبب', 'الحالة', 'القراءة قبل', 'القراءة بعد', 'الفرق', 'استلمها', 'سُلّمت', 'ملاحظات'],
        rows: st.rows.map((w) => [w.number, dayOf(w.receivedAt), timeOf(w.receivedAt), w.customerName, w.customerPhone ?? '', w.customerArea, w.boardNo, w.watchNo, purposeLabel(w.purpose), STATUS_LABEL[w.status], w.readingBefore ?? '', w.readingAfter ?? '', readingDiff(w) ?? '', who(w.receivedBy), w.installedAt ? `ركّبت ${dayOf(w.installedAt)} ${timeOf(w.installedAt)}` : w.deliveredAt ? `${dayOf(w.deliveredAt)} ${timeOf(w.deliveredAt)}` : '', [w.notes, w.testNotes, w.installNote && `التركيب: ${w.installNote}`].filter(Boolean).join(' · ')]),
      }
      await downloadExcel([section], 'نظام مخيم 2 · كشف الساعات', 'mukhayyam2-watches.xlsx')
      toast('نُزّل ملف Excel')
    } catch { toast('تعذّر تجهيز الملف', 'danger') } finally { setBusy(false) }
  }

  return (
    <div className="watches watch-statement">
      <header className="ph">
        <div>
          <h1>كشف الساعات</h1>
          <p className="muted">الساعات اللي استلمناها بالفترة اللي بتحددها: أسبوع، شهر، أو من تاريخ لتاريخ.</p>
        </div>
        <div className="ph-actions no-print">
          <Button variant="ghost" icon={<ArrowRight size={17} />} onClick={() => navigate('/watches')}>رجوع للساعات</Button>
          <Button variant="secondary" icon={<Printer size={17} />} onClick={() => window.print()}>طباعة / PDF</Button>
          <Button variant="secondary" icon={<FileSpreadsheet size={17} />} busy={busy} onClick={() => void excel()}>Excel</Button>
        </div>
      </header>

      <div className="no-print">
        <RangeFilter from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t) }} />
        <div className="chips" role="group" aria-label="السبب">
          <Chip pressed={purpose === 'all'} onClick={() => setPurpose('all')}>كل الأسباب</Chip>
          {PURPOSES.map((p) => <Chip key={p.key} pressed={purpose === p.key} onClick={() => setPurpose(p.key)}>{p.label}</Chip>)}
        </div>
        <div className="chips" role="group" aria-label="الحالة">
          <Chip pressed={status === 'all'} onClick={() => setStatus('all')}>كل الحالات</Chip>
          {(Object.keys(STATUS_LABEL) as WatchStatus[]).map((s) => <Chip key={s} pressed={status === s} onClick={() => setStatus(s)}>{STATUS_LABEL[s]}</Chip>)}
        </div>
      </div>

      <section className="card ws-summary" aria-label="الملخص">
        <p className="ws-period num"><b>الفترة:</b> {period}</p>
        <div className="ws-counts num">
          <span><small>إجمالي الساعات</small><b>{st.total}</b></span>
          {st.byPurpose.filter((p) => p.count).map((p) => <span key={p.key}><small>{p.label}</small><b>{p.count}</b></span>)}
          {st.byStatus.filter((p) => p.count).map((p) => <span key={p.key}><small>{p.label}</small><b>{p.count}</b></span>)}
        </div>
      </section>

      <div className="tbl-wrap">
        <table className="tbl ws-table">
          <thead><tr><th>#</th><th>اليوم والتاريخ</th><th>الوقت</th><th>الزبون</th><th>الجوال</th><th>المنطقة</th><th>الطبلون</th><th>رقم الساعة</th><th>السبب</th><th>الحالة</th><th>قبل</th><th>بعد</th><th>الفرق</th><th>استلمها</th></tr></thead>
          <tbody>
            {st.rows.length === 0 ? <tr><td colSpan={14} className="muted">{list === undefined ? 'جاري التحميل…' : 'ما في ساعات بهذه الفترة.'}</td></tr> : st.rows.map((w) => (
              <tr key={w.id}>
                <td className="num">{w.number}</td>
                <td>{dayOf(w.receivedAt)}</td>
                <td className="num">{timeOf(w.receivedAt)}</td>
                <td>{w.customerName}</td>
                <td className="num ltr">{w.customerPhone ? formatPhone(w.customerPhone) : ''}</td>
                <td>{w.customerArea}</td>
                <td className="num">{w.boardNo}</td>
                <td className="num">{w.watchNo}</td>
                <td>{purposeLabel(w.purpose)}</td>
                <td>{STATUS_LABEL[w.status]}</td>
                <td className="num">{w.readingBefore ?? ''}</td>
                <td className="num">{w.readingAfter ?? ''}</td>
                <td className="num">{readingDiff(w) ?? ''}</td>
                <td>{who(w.receivedBy)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
