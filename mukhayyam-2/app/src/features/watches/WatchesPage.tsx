import { CheckCheck, FileText, FlaskConical, HandCoins, Pencil, Phone, Plus, Search, UserRound, Watch, Wrench } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { formatPhone, isValidPhone, normalizePhone } from '../../lib/phone'
import { EmptyArt } from '../../ui/fx/EmptyArt'
import { MeterArt } from '../../ui/fx/MeterArt'
import { Dialog } from '../../ui/Dialog'
import { Chip } from '../../ui/form'
import { Button, Pill, type Tone } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { useEmployeeNames } from '../generation/repo'
import { SubscriberField } from '../tasks/SubscriberField'
import { PURPOSES, STATUS_LABEL, isClosed, matchesWatch, purposeLabel, readingDiff, sortWatches, whenLabel, type WatchIntake, type WatchPurpose, type WatchStatus } from './model'
import { receiveWatch, refreshWatches, updateWatch, useWatches } from './repo'

const TONE: Record<WatchStatus, Tone> = { received: 'warn', testing: 'info', tested: 'brand', installed: 'ok', delivered: 'ok' }
type Filter = 'open' | 'all' | WatchStatus

/** The watches customers leave at the office: received, sent up for the test (readings before and after), handed back. */
export function WatchesPage() {
  useDocumentTitle('الساعات')
  const toast = useToast()
  const navigate = useNavigate()
  const names = useEmployeeNames()
  const list = useWatches()
  const [filter, setFilter] = useState<Filter>('open')
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [testing, setTesting] = useState<string | null>(null)
  const [installing, setInstalling] = useState<string | null>(null)

  useEffect(() => {
    void refreshWatches()
    const t = window.setInterval(() => void refreshWatches(), 20_000)
    return () => window.clearInterval(t)
  }, [])

  const all = useMemo(() => list ?? [], [list])
  const count = (s: WatchStatus) => all.filter((w) => w.status === s).length
  const shown = useMemo(
    () => sortWatches(all.filter((w) => (filter === 'all' ? true : filter === 'open' ? !isClosed(w) : w.status === filter) && matchesWatch(w, q))),
    [all, filter, q],
  )
  const lastReading = all.find((w) => w.readingAfter !== null)?.readingAfter ?? null
  const byId = (id: string | null) => (id ? all.find((w) => w.id === id) ?? null : null)
  const editW = byId(editing)
  const testW = byId(testing)
  const installW = byId(installing)

  async function step(w: WatchIntake, status: WatchStatus, msg: string) {
    try { await updateWatch(w, { status }); toast(msg) } catch { toast('تعذّر الحفظ. حاول مرة ثانية.', 'danger') }
  }

  return (
    <div className="watches">
      <header className="ph">
        <div>
          <h1>الساعات</h1>
          <p className="muted">سجّل كل ساعة بتستلمها من زبون: بيتسجل اليوم والتاريخ والوقت واسمك، وبعدين الفحص (القراءة قبل وبعد) والتسليم.</p>
        </div>
        <div className="ph-actions">
          <Button variant="secondary" size="lg" icon={<FileText size={18} />} onClick={() => navigate('/watches/statement')}>كشف الساعات</Button>
          <Button variant="primary" size="lg" icon={<Plus size={18} />} onClick={() => setAdding(true)}>استلام ساعة</Button>
        </div>
      </header>

      <div className="watch-hero">
        <MeterArt reading={lastReading} size={190} />
        <p className="muted">{lastReading === null ? 'آخر قراءة بعد الفحص بتظهر هون.' : <>آخر قراءة بعد فحص: <b className="num">{lastReading}</b></>}</p>
      </div>

      <div className="watch-tiles" role="group" aria-label="حالة الساعات">
        {(['received', 'testing', 'tested', 'installed', 'delivered'] as const).map((s) => (
          <button key={s} type="button" className="tb-tile" data-tone={TONE[s]} aria-pressed={filter === s} onClick={() => setFilter(filter === s ? 'open' : s)}>
            <span className="tb-top">{STATUS_LABEL[s]}</span>
            <b className="num">{count(s)}</b>
          </button>
        ))}
      </div>

      <div className="task-search"><Search size={20} aria-hidden="true" /><input type="search" aria-label="بحث بالساعات" placeholder="ابحث بالاسم، الجوال، رقم الساعة أو رقم السجل" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="chips" role="group" aria-label="تصفية">
        <Chip pressed={filter === 'open'} onClick={() => setFilter('open')}>عند المكتب</Chip>
        <Chip pressed={filter === 'all'} onClick={() => setFilter('all')}>الكل</Chip>
      </div>

      {list === undefined ? null : shown.length === 0 ? (
        <div className="card card-empty watch-empty"><EmptyArt kind="clipboard" /><p>{all.length ? 'ما في ساعات بهذا الفلتر.' : 'لسا ما سجّلت أي ساعة. اضغط «استلام ساعة» لما يجيك زبون.'}</p></div>
      ) : (
        <ul className="watch-list">
          {shown.map((w) => {
            const diff = readingDiff(w)
            return (
              <li key={w.id} className="card watch-card" data-status={w.status}>
                <div className="watch-top">
                  <span className="task-no num">{w.number}</span>
                  <span className="watch-who"><b><UserRound size={15} />{w.customerName}</b>
                    {w.customerPhone && <a href={`tel:${w.customerPhone}`} className="num ltr"><Phone size={14} />{formatPhone(w.customerPhone)}</a>}
                  </span>
                  <Pill tone={TONE[w.status]}>{STATUS_LABEL[w.status]}</Pill>
                </div>
                <div className="watch-meta">
                  <Pill tone="neutral" dot={false}>{purposeLabel(w.purpose)}</Pill>
                  {(w.customerArea || w.boardNo) && <small className="watch-sub muted">{[w.customerArea, w.boardNo && `طبلون ${w.boardNo}`].filter(Boolean).join(' · ')}</small>}
                  {w.watchNo && <span>رقم الساعة: <b className="num">{w.watchNo}</b></span>}
                </div>
                <div className="watch-times num">
                  <span><small>استُلمت</small> {whenLabel(w.receivedAt)}{w.receivedBy && names.get(w.receivedBy) ? ` · ${names.get(w.receivedBy)}` : ''}</span>
                  {w.testingAt && <span><small>طلعت للفحص</small> {whenLabel(w.testingAt)}</span>}
                  {w.testedAt && <span><small>انفحصت</small> {whenLabel(w.testedAt)}{w.testedBy && names.get(w.testedBy) ? ` · ${names.get(w.testedBy)}` : ''}</span>}
                  {w.installedAt && <span><small>تركّبت</small> {whenLabel(w.installedAt)}{w.installedBy && names.get(w.installedBy) ? ` · ${names.get(w.installedBy)}` : ''}</span>}
                  {w.deliveredAt && <span><small>سُلّمت</small> {whenLabel(w.deliveredAt)}{w.deliveredBy && names.get(w.deliveredBy) ? ` · ${names.get(w.deliveredBy)}` : ''}</span>}
                </div>
                {(w.readingBefore !== null || w.readingAfter !== null) && (
                  <div className="watch-readings num">
                    <span>القراءة قبل <b>{w.readingBefore ?? '—'}</b></span>
                    <span>القراءة بعد <b>{w.readingAfter ?? '—'}</b></span>
                    {diff !== null && <span>الفرق <b>{diff}</b></span>}
                  </div>
                )}
                {(w.notes || w.testNotes || w.installNote) && <p className="watch-notes">{[w.notes, w.testNotes, w.installNote && `التركيب: ${w.installNote}`].filter(Boolean).join(' · ')}</p>}
                <div className="watch-actions">
                  <button type="button" className="icon-btn" aria-label="تعديل بيانات الساعة" title="تعديل" onClick={() => setEditing(w.id)}><Pencil size={17} /></button>
                  {w.status === 'received' && <Button variant="secondary" icon={<FlaskConical size={16} />} onClick={() => void step(w, 'testing', 'طلعت الساعة للفحص')}>طلعت للفحص</Button>}
                  {(w.status === 'received' || w.status === 'testing' || w.status === 'tested') && <Button variant={w.status === 'tested' ? 'secondary' : 'primary'} icon={<CheckCheck size={16} />} onClick={() => setTesting(w.id)}>{w.status === 'tested' ? 'تعديل نتيجة الفحص' : 'تسجيل نتيجة الفحص'}</Button>}
                  {w.status === 'tested' && w.purpose === 'new_subscription' && <Button variant="primary" icon={<Wrench size={16} />} onClick={() => setInstalling(w.id)}>تم التركيب للمشترك</Button>}
                  {w.status === 'tested' && <Button variant={w.purpose === 'new_subscription' ? 'secondary' : 'primary'} icon={<HandCoins size={16} />} onClick={() => void step(w, 'delivered', 'سُلّمت الساعة للزبون')}>سُلّمت للزبون</Button>}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {adding && <WatchFormDialog onClose={() => setAdding(false)} />}
      {editW && <WatchFormDialog key={editW.id} watch={editW} onClose={() => setEditing(null)} />}
      {installW && <InstallDialog key={installW.id} watch={installW} onClose={() => setInstalling(null)} />}
      {testW && <TestDialog key={testW.id} watch={testW} onClose={() => setTesting(null)} />}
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
      if (watch) await updateWatch(watch, { customerName: name, customerPhone: phone || null, customerArea: area, boardNo: board, watchNo, purpose, notes })
      else await receiveWatch({ customerName: name, customerPhone: phone || null, customerArea: area, boardNo: board, watchNo, purpose, notes })
      toast(watch ? 'تم تعديل بيانات الساعة' : 'تم تسجيل استلام الساعة')
      onClose()
    } catch { setError('تعذّر الحفظ. حاول مرة ثانية.'); setBusy(false) }
  }

  return (
    <Dialog open onClose={onClose} title={watch ? 'تعديل بيانات الساعة' : 'استلام ساعة'} subtitle={watch ? undefined : 'بيتسجل اليوم والتاريخ والوقت واسمك تلقائياً.'} icon={<Watch size={20} />}
      footer={<><Button variant="ghost" onClick={onClose}>إلغاء</Button><Button variant="primary" busy={busy} icon={<CheckCheck size={17} />} onClick={() => void save()}>{watch ? 'حفظ التعديل' : 'تسجيل الاستلام'}</Button></>}>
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

/** The result of the test: the reading before and after. */
function TestDialog({ watch, onClose }: { watch: WatchIntake; onClose(): void }) {
  const toast = useToast()
  const [before, setBefore] = useState(watch.readingBefore === null ? '' : String(watch.readingBefore))
  const [after, setAfter] = useState(watch.readingAfter === null ? '' : String(watch.readingAfter))
  const [notes, setNotes] = useState(watch.testNotes)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const parse = (s: string) => (s.trim() === '' ? null : Number(s.replace(/,/g, '.')))
  const b = parse(before), a = parse(after)

  async function save() {
    if (busy) return
    if ((b !== null && (Number.isNaN(b) || b < 0)) || (a !== null && (Number.isNaN(a) || a < 0))) return setError('القراءة رقم صحيح أو عشري.')
    setBusy(true); setError(null)
    try {
      await updateWatch(watch, { readingBefore: b, readingAfter: a, testNotes: notes, status: watch.status === 'delivered' ? 'delivered' : 'tested' })
      toast('انحفظت نتيجة الفحص')
      onClose()
    } catch { setError('تعذّر الحفظ. حاول مرة ثانية.'); setBusy(false) }
  }

  return (
    <Dialog open onClose={onClose} title="نتيجة الفحص" subtitle={`${watch.customerName} · ${purposeLabel(watch.purpose)}`} icon={<FlaskConical size={20} />}
      footer={<><Button variant="ghost" onClick={onClose}>إلغاء</Button><Button variant="primary" busy={busy} icon={<CheckCheck size={17} />} onClick={() => void save()}>حفظ النتيجة</Button></>}>
      <div className="form-grid" onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void save() }}>
        <div className="form-card">
          <div className="watch-test-meters">
            <MeterArt reading={b !== null && !Number.isNaN(b) ? before : null} size={120} />
            <MeterArt reading={a !== null && !Number.isNaN(a) ? after : null} size={120} />
          </div>
          <div className="two-col">
            <label className="field"><span className="label">القراءة قبل <small className="muted">· اختياري</small></span><input className="input big ltr num" inputMode="decimal" autoFocus value={before} onChange={(e) => setBefore(e.target.value)} /></label>
            <label className="field"><span className="label">القراءة بعد <small className="muted">· اختياري</small></span><input className="input big ltr num" inputMode="decimal" value={after} onChange={(e) => setAfter(e.target.value)} /></label>
          </div>
          {b !== null && a !== null && !Number.isNaN(b) && !Number.isNaN(a) && <p className="field-hint">الفرق: <b className="num">{Math.round((a - b) * 1000) / 1000}</b></p>}
          <p className="field-hint">لو القراءة مش معك هلق احفظ بدونها، وارجع أكملها من «تعديل نتيجة الفحص» لما توصلك.</p>
          <input className="input" aria-label="ملاحظات الفحص" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ملاحظات الفحص (اختياري)" />
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
    </Dialog>
  )
}

/** A watch for a new subscriber was installed for him: where (the board, the place). */
function InstallDialog({ watch, onClose }: { watch: WatchIntake; onClose(): void }) {
  const toast = useToast()
  const [note, setNote] = useState(watch.installNote)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  async function save() {
    if (busy) return
    setBusy(true); setError(null)
    try { await updateWatch(watch, { installNote: note, status: 'installed' }); toast('سُجّل تركيب الساعة للمشترك'); onClose() }
    catch { setError('تعذّر الحفظ. حاول مرة ثانية.'); setBusy(false) }
  }
  return (
    <Dialog open onClose={onClose} title="تركيب الساعة للمشترك" subtitle={watch.customerName} icon={<Wrench size={20} />}
      footer={<><Button variant="ghost" onClick={onClose}>إلغاء</Button><Button variant="primary" busy={busy} icon={<CheckCheck size={17} />} onClick={() => void save()}>تم التركيب</Button></>}>
      <div className="form-grid" onKeyDown={(e) => { if (e.key === 'Enter') void save() }}>
        <div className="form-card">
          <label className="field"><span className="label">مكان التركيب <small className="muted">· اختياري</small></span><input className="input big" autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثل: طبلون 15 · أبو عمار" /></label>
        </div>
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
    </Dialog>
  )
}
