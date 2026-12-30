import { FileSpreadsheet, Pencil, Phone, Plus, Printer, Search, Trash2, UserRound, Watch } from 'lucide-react'
import { useDeferredValue, useEffect, useMemo, useState } from 'react'
import { addDays, describeDay, toISODate, todayISO, type ISODate } from '../../lib/dates'
import { formatPhone, isValidPhone, normalizePhone } from '../../lib/phone'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { Dialog } from '../../ui/Dialog'
import { useConfirm } from '../../ui/Confirm'
import { EmptyArt } from '../../ui/fx/EmptyArt'
import { Chip } from '../../ui/form'
import { useShowMore } from '../../lib/useShowMore'
import { Button } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { useEmployeeNames } from '../generation/repo'
import type { Section } from '../reports/build'
import { downloadExcel } from '../reports/excel'
import { RangeFilter } from '../sheets/RangeFilter'
import { SubscriberField } from '../tasks/SubscriberField'
import { PURPOSES, matchesWatch, purposeLabel, watchStatement, type WatchIntake, type WatchPurpose } from './model'
import { deleteWatch, receiveWatch, refreshWatches, updateWatch, useWatches, watchWatchesLive } from './repo'

const timeFmt = new Intl.DateTimeFormat('ar-EG-u-nu-latn', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Gaza' })
const dayText = (iso: string) => { const d = describeDay(toISODate(new Date(iso))); return `${d.weekday} ${d.date}` }

/** The log of watches received at the office: the day, date and time, who brought it and why. With a period, print and Excel. */
export function WatchesPage() {
  useDocumentTitle('الساعات')
  const toast = useToast()
  const confirm = useConfirm()
  const names = useEmployeeNames()
  const list = useWatches()
  const today = todayISO()
  const [from, setFrom] = useState<ISODate | ''>(addDays(today, -29))
  const [to, setTo] = useState<ISODate | ''>(today)
  const [purpose, setPurpose] = useState<WatchPurpose | 'all'>('all')
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Brings what the others wrote: now, every 20 seconds, and when the page is looked at again.
  useEffect(() => {
    void refreshWatches()
    const stop = watchWatchesLive()
    const t = window.setInterval(() => void refreshWatches(), 20_000)
    const look = () => { if (document.visibilityState === 'visible') void refreshWatches() }
    document.addEventListener('visibilitychange', look)
    return () => { stop(); window.clearInterval(t); document.removeEventListener('visibilitychange', look) }
  }, [])

  // The box answers each letter at once; the table follows when the phone has a moment.
  const search = useDeferredValue(q)
  const st = useMemo(() => {
    const s = watchStatement(list ?? [], { from, to, purpose })
    const rows = s.rows.filter((w) => matchesWatch(w, search)).reverse()
    return { ...s, rows, total: rows.length }
  }, [list, from, to, purpose, search])
  const page = useShowMore(st.rows, `${from}|${to}|${purpose}|${search}`)
  const editW = editing ? (list ?? []).find((w) => w.id === editing) ?? null : null
  const who = (id: string | null) => (id ? names.get(id) ?? '' : '')
  const period = from && to ? `من ${dayText(`${from}T12:00:00`)} إلى ${dayText(`${to}T12:00:00`)}` : from ? `من ${dayText(`${from}T12:00:00`)}` : to ? `حتى ${dayText(`${to}T12:00:00`)}` : 'كل الفترات'

  async function remove(w: WatchIntake) {
    const yes = await confirm({ title: `حذف ساعة ${w.customerName}؟`, message: 'بينحذف السجل نهائياً من القائمة والكشف.', confirmLabel: 'حذف', danger: true })
    if (!yes) return
    try { await deleteWatch(w); toast('تم حذف السجل') } catch { toast('تعذّر الحذف. حاول مرة ثانية.', 'danger') }
  }

  async function excel() {
    setBusy(true)
    try {
      const section: Section = {
        key: 'watches',
        title: `كشف الساعات · ${period}`,
        columns: ['#', 'اليوم والتاريخ', 'الوقت', 'الزبون', 'الجوال', 'المنطقة', 'الطبلون', 'رقم الساعة', 'السبب', 'استلمها', 'ملاحظات'],
        rows: [...st.rows].reverse().map((w) => [w.number, dayText(w.receivedAt), timeFmt.format(new Date(w.receivedAt)), w.customerName, w.customerPhone ?? '', w.customerArea, w.boardNo, w.watchNo, purposeLabel(w.purpose), who(w.receivedBy), w.notes]),
      }
      await downloadExcel([section], 'نظام مخيم 2 · كشف الساعات', 'mukhayyam2-watches.xlsx')
      toast('نُزّل ملف Excel')
    } catch { toast('تعذّر تجهيز الملف', 'danger') } finally { setBusy(false) }
  }

  return (
    <div className="watches watch-statement">
      <header className="ph">
        <div>
          <h1>الساعات</h1>
          <p className="muted">سجّل كل ساعة بتستلمها: بيتسجل اليوم والتاريخ والوقت واسمك، وبتطلع بالجدول تحت.</p>
        </div>
        <div className="ph-actions no-print">
          <Button variant="secondary" size="lg" icon={<Printer size={18} />} onClick={() => window.print()}>طباعة / PDF</Button>
          <Button variant="secondary" size="lg" icon={<FileSpreadsheet size={18} />} busy={busy} onClick={() => void excel()}>Excel</Button>
          <Button variant="primary" size="lg" icon={<Plus size={18} />} onClick={() => setAdding(true)}>استلام ساعة</Button>
        </div>
      </header>

      <div className="no-print">
        <RangeFilter from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t) }} />
        <div className="task-search"><Search size={20} aria-hidden="true" /><input type="search" aria-label="بحث بالساعات" placeholder="ابحث بالاسم، الجوال، رقم الساعة أو رقم السجل" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="chips" role="group" aria-label="السبب">
          <Chip pressed={purpose === 'all'} onClick={() => setPurpose('all')}>كل الأسباب</Chip>
          {PURPOSES.map((p) => <Chip key={p.key} pressed={purpose === p.key} onClick={() => setPurpose(p.key)}>{p.label}</Chip>)}
        </div>
      </div>

      <section className="card ws-summary" aria-label="الملخص">
        <p className="ws-period num"><b>الفترة:</b> {period}</p>
        <div className="ws-counts num">
          <span><small>الساعات المستلمة</small><b>{st.total}</b></span>
          {PURPOSES.map((p) => ({ p, n: st.rows.filter((w) => w.purpose === p.key).length })).filter((x) => x.n).map((x) => <span key={x.p.key}><small>{x.p.label}</small><b>{x.n}</b></span>)}
        </div>
      </section>

      {list !== undefined && st.rows.length === 0 ? (
        <div className="card card-empty watch-empty"><EmptyArt kind="clipboard" /><p>{(list ?? []).length ? 'ما في ساعات بهذه الفترة.' : 'لسا ما سجّلت أي ساعة. اضغط «استلام ساعة» لما تستلم وحدة.'}</p></div>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl ws-table">
            <thead><tr><th>#</th><th>اليوم والتاريخ</th><th>الوقت</th><th>الزبون</th><th>الجوال</th><th>المنطقة</th><th>الطبلون</th><th>رقم الساعة</th><th>السبب</th><th>استلمها</th><th>ملاحظات</th><th className="no-print">إجراءات</th></tr></thead>
            <tbody>
              {page.visible.map((w) => (
                <tr key={w.id}>
                  <td className="num">{w.number}</td>
                  <td>{dayText(w.receivedAt)}</td>
                  <td className="num">{timeFmt.format(new Date(w.receivedAt))}</td>
                  <td><b><UserRound size={13} aria-hidden="true" /> {w.customerName}</b></td>
                  <td className="num ltr">{w.customerPhone ? <a href={`tel:${w.customerPhone}`}><Phone size={12} aria-hidden="true" /> {formatPhone(w.customerPhone)}</a> : ''}</td>
                  <td>{w.customerArea}</td>
                  <td className="num">{w.boardNo}</td>
                  <td className="num">{w.watchNo}</td>
                  <td>{purposeLabel(w.purpose)}</td>
                  <td>{who(w.receivedBy)}</td>
                  <td className="ws-notes">{w.notes}</td>
                  <td className="no-print ws-actions">
                    <button type="button" className="icon-btn" aria-label="تعديل" title="تعديل" onClick={() => setEditing(w.id)}><Pencil size={16} /></button>
                    <button type="button" className="icon-btn" aria-label="حذف" title="حذف" onClick={() => void remove(w)}><Trash2 size={16} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {page.left > 0 && <div className="show-more no-print"><Button variant="secondary" onClick={page.more}>عرض المزيد ({page.left})</Button></div>}
        </div>
      )}

      {adding && <WatchFormDialog onClose={() => setAdding(false)} />}
      {editW && <WatchFormDialog key={editW.id} watch={editW} onClose={() => setEditing(null)} />}
    </div>
  )
}

/** Receives a watch (new), or fixes what was written about one. */
function WatchFormDialog({ watch, onClose }: { watch?: WatchIntake; onClose(): void }) {
  const toast = useToast()
  const [name, setName] = useState(watch?.customerName ?? '')
  const [phone, setPhone] = useState(watch?.customerPhone ?? '')
  const [watchNo, setWatchNo] = useState(watch?.watchNo ?? '')
  const [area, setArea] = useState(watch?.customerArea ?? '')
  const [board, setBoard] = useState(watch?.boardNo ?? '')
  const [purpose, setPurpose] = useState<WatchPurpose>(watch?.purpose ?? 'check')
  const [notes, setNotes] = useState(watch?.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save() {
    if (busy) return
    if (!name.trim()) return setError('اكتب اسم الزبون.')
    if (phone && !isValidPhone(phone)) return setError('رقم الجوال 10 خانات ويبدأ بـ 059 أو 056.')
    setBusy(true); setError(null)
    try {
      const data = { customerName: name, customerPhone: phone || null, customerArea: area, boardNo: board, watchNo, purpose, notes }
      if (watch) await updateWatch(watch, data)
      else await receiveWatch(data)
      toast(watch ? 'تم تعديل السجل' : 'تم تسجيل استلام الساعة')
      onClose()
    } catch { setError('تعذّر الحفظ. حاول مرة ثانية.'); setBusy(false) }
  }

  return (
    <Dialog open onClose={onClose} title={watch ? 'تعديل سجل الساعة' : 'استلام ساعة'} subtitle={watch ? `تم الاستلام: ${dayText(watch.receivedAt)} · ${timeFmt.format(new Date(watch.receivedAt))}` : 'بيتسجل اليوم والتاريخ والوقت واسمك تلقائياً.'} icon={<Watch size={20} />}
      footer={<><Button variant="ghost" onClick={onClose}>إلغاء</Button><Button variant="primary" busy={busy} onClick={() => void save()}>{watch ? 'حفظ التعديل' : 'تسجيل الاستلام'}</Button></>}>
      <div className="form-grid" onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save() }}>
        <div className="form-card">
          <SubscriberField label="اسم الزبون" value={name} placeholder="اكتب اسمين وبتطلع بياناته من المشتركين" onChange={(v) => { setName(v); setArea(''); setBoard('') }} onPick={(x) => { setPhone(x.p ?? ''); setArea(x.a ?? ''); setBoard(x.b ?? '') }} />
          {(area || board) && <small className="watch-sub muted">{[area, board && `طبلون ${board}`].filter(Boolean).join(' · ')}</small>}
          <div className="two-col">
            <label className="field"><span className="label">جوال الزبون <small className="muted">· اختياري</small></span><input className="input ltr num" type="tel" inputMode="tel" placeholder="059 000 0000" value={formatPhone(phone)} onChange={(e) => setPhone(normalizePhone(e.target.value))} /></label>
            <label className="field"><span className="label">رقم الساعة <small className="muted">· اختياري</small></span><input className="input num" value={watchNo} onChange={(e) => setWatchNo(e.target.value)} placeholder="الرقم المكتوب عليها" /></label>
          </div>
        </div>
        <div className="form-card">
          <span className="form-card-title">ليش استلمتها؟</span>
          <div className="chips">{PURPOSES.map((p) => <Chip key={p.key} pressed={purpose === p.key} onClick={() => setPurpose(p.key)}>{p.label}</Chip>)}</div>
          <input className="input" aria-label="ملاحظات" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ملاحظات (اختياري)، مثل: الشاشة مكسورة" />
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
    </Dialog>
  )
}
