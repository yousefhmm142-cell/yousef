import { useSealDraft } from './useSealDraft'
import {useEmployee} from '../../auth/AuthProvider'
import {TaskPicker,type SealTaskChoice} from './TaskPicker'
import {matchesChoice} from './taskChoices'
import { getSupabase } from '../../data/supabase'
import { Check, CircleAlert, Plus, Stamp, X } from 'lucide-react'
import { FootHint,SummaryAside,saveOnCtrlEnter } from '../../ui/SummaryAside'
import { useEffect,useRef,useState } from 'react'
import { todayISO } from '../../lib/dates'
import { Dialog } from '../../ui/Dialog'
import { Chip,TextField } from '../../ui/form'
import { Button } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { useConfirm } from '../../ui/Confirm'
import { SubscriberField } from '../tasks/SubscriberField'
import { recordSeal,finishTaskWithSeal,returnToStock,sealErrorText } from './repo'
import { composeDetails,ordinalWord,parseSealNumbers,sealStatusInfo,splitDetails,WORK_CHOICES,type Seal,type SealData, previousOnBoard } from './model'
import { SealHistoryButton } from './SealHistory'
import { dayLabel,SealPill } from './parts'
import { buzz } from '../../lib/appearance'

// ---------- What happened to a seal ----------
type Outcome = 'used' | 'damaged' | 'lost'
const outcomes: Array<{ value: Outcome; label: string }> = [
  { value: 'used', label: 'مستخدم' },
  { value: 'damaged', label: 'تالف' },
  { value: 'lost', label: 'ضائع' },
]

export function UseDialog({ data, seal, onClose }: { data: SealData; seal?: Seal; onClose(): void }) {
  const toast = useToast()
  const me=useEmployee()
  const [taskId,setTaskId]=useState(seal?.taskId ?? '')
  const [taskQuery,setTaskQuery]=useState('')
  const [pickedTask,setPickedTask]=useState<SealTaskChoice|null>(null)
  const recentTasks=useRef<SealTaskChoice[]>([])
  const [candidates,setCandidates]=useState<SealTaskChoice[]>([])
  const [linkError,setLinkError]=useState(false)
  const [tasksLoading,setTasksLoading]=useState(false)
  const [no, setNo] = useState(seal ? String(seal.sealNo) : '')
  const [status, setStatus] = useState<Outcome>(seal && (seal.status === 'damaged' || seal.status === 'lost') ? seal.status : 'used')
  const [date, setDate] = useState(seal?.usedOn ?? todayISO())
  const start = seal ? splitDetails(seal.details, seal.boardNo) : { board: '', work: '', subscriber: '' }
  const [board, setBoard] = useState(start.board)
  const [work, setWork] = useState(start.work)
  const [subscriber, setSubscriber] = useState(start.subscriber)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const first = useRef<HTMLInputElement>(null)
  const boardBox = useRef<HTMLInputElement>(null)
  const formBox = useRef<HTMLDivElement>(null)

  const n = parseSealNumbers(no).numbers[0]
  const found = n ? data.seals.find((s) => s.sealNo === n) : undefined
  // What this seal said when it was opened here: a different record on it now was made on another device.
  const [opened, setOpened] = useState<Pick<Seal, 'sealNo' | 'status' | 'details'> | null>(null)
  if (found?.sealNo !== opened?.sealNo) setOpened(found ? { sealNo: found.sealNo, status: found.status, details: found.details } : null)
  const changedElsewhere = !busy && !!found && opened?.sealNo === found.sealNo && (found.status === 'used' || found.status === 'damaged' || found.status === 'lost') && (found.status !== opened.status || found.details !== opened.details)
  useEffect(()=>{setTaskQuery('');setPickedTask(null);setCandidates([]);recentTasks.current=[]},[found?.sealNo,found?.technicianId])
  useEffect(()=>{let live=true;setLinkError(false);setTasksLoading(false)
    if(!found?.technicianId){setCandidates([]);return}
    const holder=found.technicianId,sealNo=found.sealNo,query=taskQuery.trim()
    const fallback=()=>{if(live){setCandidates(recentTasks.current.filter(t=>(t.technician_id===holder || (t.is_prepared===true && t.technician_id===null)) && matchesChoice(t,query)).map(t=>({...t,total_count:undefined})));setLinkError(true);setTasksLoading(false)}}
    const load=async()=>{
      const sb=getSupabase();if(!sb || !navigator.onLine){fallback();return}
      if(live)setTasksLoading(true)
      try{const res=await sb.rpc('seal_task_search',{p_seal:sealNo,p_query:query});if(live){
        if(res.error){fallback();return}
        const rows=(res.data ?? []).filter((t:SealTaskChoice)=>t.technician_id===holder || (t.is_prepared===true && t.technician_id===null))
        setTasksLoading(false);setLinkError(false);setCandidates(rows)
        if(!query)recentTasks.current=rows
      }}catch{fallback()}
    }
    setTasksLoading(true)
    const timer=window.setTimeout(()=>void load(),query?200:0)
    window.addEventListener('online',load)
    return ()=>{live=false;window.clearTimeout(timer);window.removeEventListener('online',load)}
  },[found?.sealNo,found?.technicianId,taskQuery])
  const selectedTask=candidates.find(t=>t.id===taskId) ?? (pickedTask?.id===taskId?pickedTask:undefined)
  useEffect(()=>{if(!seal)setTaskId(found?.taskId ?? '')},[found?.sealNo,found?.taskId,seal])
  const draft=useSealDraft(me.id,found?.technicianId ? found : undefined,{status,date,board,work,subscriber,taskId,choice:pickedTask})
  function restoreDraft() {
    const d=draft.offer
    if (!d) return
    setStatus(d.status);setDate(d.date);setBoard(d.board);setWork(d.work);setSubscriber(d.subscriber)
    setTaskId(d.taskId);setPickedTask(d.choice)
    draft.resume()
  }
  const typed = no.replace(/\D/g, '').length >= 6
  const bad = typed && !found ? 'هذا الرقم غير موجود في أي رول مسجّل.' : null
  const batch = found?.batchId ? data.batches.find((b) => b.id === found.batchId) : null
  // One board can serve several subscribers: they are kept in the same brackets, separated by «، ».
  const subs = subscriber.split(/\s*،\s*/)
  const setSub = (i: number, v: string) => setSubscriber(subs.map((x, k) => (k === i ? v : x)).join('، '))
  const addSub = () => setSubscriber([...subs, ''].join('، '))
  const dropSub = (i: number) => { draft.edit(); setSubscriber(subs.filter((_, k) => k !== i).join('، ')) }
  const subscriberLine = subs.map((x) => x.trim()).filter(Boolean).join('، ')
  const line = status === 'used' ? composeDetails({ board, work, subscriber: subscriberLine }) : work.trim() || (status === 'damaged' ? 'تالف' : 'ضائع')

  useEffect(() => {
    if(seal)formBox.current?.querySelector<HTMLElement>('.seal-task-trigger, input')?.focus({preventScroll:true})
    else first.current?.focus()
  }, [seal])
  // When the number typed reaches a seal that already has details, show them for editing.
  useEffect(() => {
    if (seal || !found) return
    if (found.status === 'used' || found.status === 'damaged' || found.status === 'lost') {
      const d = splitDetails(found.details, found.boardNo)
      setTaskId(found.taskId ?? '')
      setBoard(d.board)
      setWork(d.work)
      setSubscriber(d.subscriber)
      setStatus(found.status === 'used' ? 'used' : found.status)
      if (found.usedOn) setDate(found.usedOn)
    }
  }, [found?.sealNo]) // eslint-disable-line react-hooks/exhaustive-deps

  async function save(next: boolean) {
    if (!found || bad || draft.offer || busy) return
    if (changedElsewhere && !(await confirm({ title: `الختم ${found.sealNo} انسجّل من جهاز تاني`, message: `المسجّل عليه هلا: ${sealStatusInfo[found.status].label}${found.details ? ` — ${found.details}` : ''}. إذا حفظت بتكتب فوقه.`, confirmLabel: 'اكتب فوقه', danger: true }))) return
    const seen = { status: found.status, details: found.details }
    setBusy(true)
    setError(null)
    try {
      // A seal that was out and is now recorded can be taken back at once («تراجع»): it goes back to «غير مستخدم».
      const wasOut = found.status === 'issued'
      const no = found.sealNo
      // An unfinished suggestion prefills the form without bypassing office completion.
      const choice=selectedTask
      const pending=choice?.task_status && choice.task_status!=='done'
      if(status==='used' && pending && choice){
        await finishTaskWithSeal(no,choice.id,choice.is_prepared?found.technicianId:null,date,work.trim(),board.trim(),subscriberLine,me.id)
      }else await recordSeal(no, status, date, line, status==='used' ? taskId || null : null, seen)
      draft.clear()
      buzz()
      toast(`سُجّل الختم ${no}`, 'ok', wasOut ? { label: 'تراجع', run: async () => { try { await recordSeal(no, 'issued', null, '', undefined, { status, details: line }); toast(`رجع الختم ${no} «غير مستخدم»`) } catch { toast('ما قدرنا نتراجع. افتح الختم وألغِ تسجيله.', 'danger') } } } : undefined)
      if (next && !seal) {
        setNo('');setTaskId('')
        setBoard('')
        setWork('')
        setSubscriber('')
        setStatus('used')
        setDate(todayISO())
        setBusy(false)
        first.current?.focus()
      } else onClose()
    } catch (e) {
      setError(sealErrorText(e))
      setBusy(false)
    }
  }

  const completingTask=status==='used' && !!selectedTask?.task_status && selectedTask.task_status!=='done'
  function applyChoice(t:SealTaskChoice|null){
    draft.edit()
    setTaskId(t?.id ?? '');setPickedTask(t)
    if(t){setWork(t.work ?? '');setSubscriber(t.subscriber ?? '');setBoard(t.board ?? '');setDate(t.completed_on || todayISO())}
  }
  const ready = !draft.offer && (!completingTask || !!work.trim()) && !!found && !bad && (status !== 'used' || board.trim() !== '' || work.trim() !== '')
  // Undo the record, or take the seal back to the stock: asks first, in a window.
  const confirm = useConfirm()
  const recorded = !!seal && seal.status !== 'in_stock' && seal.status !== 'issued'
  async function undo(kind: 'undo' | 'stock') {
    if (!seal) return
    const yes = await confirm(
      kind === 'undo'
        ? { title: `إلغاء تسجيل الختم ${seal.sealNo}؟`, message: 'يرجع الختم «غير مستخدم» ويُمسح ما سُجّل عليه (الطبلون والعمل).', confirmLabel: 'إلغاء التسجيل', danger: true }
        : { title: `إرجاع الختم ${seal.sealNo} للمخزن؟`, message: 'يخرج من الفني ويرجع جاهزاً للصرف، ويُمسح أي تسجيل عليه.', confirmLabel: 'إرجاع للمخزن', danger: true },
    )
    if (!yes) return
    setBusy(true)
    try {
      if (kind === 'undo') await recordSeal(seal.sealNo, 'issued', null, '', undefined, { status: seal.status, details: seal.details })
      else await returnToStock([seal.sealNo])
      draft.clear()
      toast(kind === 'undo' ? `أُلغي تسجيل الختم ${seal.sealNo}` : `رجع الختم ${seal.sealNo} للمخزن`)
      onClose()
    } catch (e) {
      setError(sealErrorText(e))
      setBusy(false)
    }
  }

  const aside = (
    <SummaryAside
      title="ملخص الختم"
      bigLabel="رقم الختم"
      big={found ? <span className="num">{found.sealNo}</span> : ''}
      rows={[['الفني', found?.technicianId ? data.names.get(found.technicianId) ?? '' : ''], ['الحالة', status === 'used' ? 'مستخدم' : status === 'damaged' ? 'تالف' : 'ضائع'], ['التاريخ', dayLabel(date)]]}
      more={status === 'used' ? [[subs.filter((x) => x.trim()).length > 1 ? 'المشتركين' : 'المشترك', subscriberLine], ['الطبلون', board.trim()], ['العمل', work.trim()]] : [['ملاحظة', work.trim()]]}
      note={line ? <span>بينكتب بالسجل: «{line}»</span> : undefined}
    />
  )

  return (
    <Dialog
      className="seal-dialog"
      open
      onClose={onClose}
      title={seal ? `الختم ${seal.sealNo}` : 'تسجيل استخدام ختم'}
      subtitle="اكتب اسم المشترك وبيتعبّى الطبلون لحاله."
      icon={<Stamp size={20} />}
      aside={aside}
      footer={
        <>
          <FootHint />
          {seal && <SealHistoryButton table="seals" record={String(seal.sealNo)} label="سجل الختم" />}
          {seal && recorded && <Button variant="ghost" disabled={busy} onClick={() => void undo('undo')}>إلغاء التسجيل</Button>}
          {seal && seal.status !== 'in_stock' && <Button variant="ghost" disabled={busy} onClick={() => void undo('stock')}>إرجاع للمخزن</Button>}
          <Button variant="ghost" onClick={onClose}>إغلاق</Button>
          {!seal && <Button variant="secondary" disabled={!ready} busy={busy} onClick={() => void save(true)}>{completingTask?'حفظ وإنجاز والتالي':'حفظ والتالي'}</Button>}
          <Button variant="primary" icon={<Check size={17} />} disabled={!ready} busy={busy} onClick={() => void save(false)}>{completingTask?'حفظ وإنجاز المهمة':'حفظ'}</Button>
        </>
      }
    >
      <div className="issue-form" ref={formBox} onKeyDown={saveOnCtrlEnter(() => { if (ready && !busy) void save(false) })}>
        {!seal && (
          <label className="seal-field">
            <span className="label">رقم الختم (يكفي الرقم، وحروف WK تُتجاهل)</span>
            <input
              ref={first}
              inputMode="numeric"
              value={no}
              placeholder="206022"
              onChange={e => {
                const value=e.target.value
                if (parseSealNumbers(value).numbers[0] !== n) {
                  setStatus('used');setDate(todayISO());setBoard('');setWork('');setSubscriber('');setTaskId('');setPickedTask(null)
                }
                setNo(value)
              }}
              onKeyDown={(e) => e.key === 'Enter' && found && !bad && boardBox.current?.focus()}
            />
          </label>
        )}
        {found && !bad ? (
          <div className="seal-found">
            <SealPill seal={found} />
            <span>{data.names.get(found.technicianId ?? '') ?? 'في المخزن'}</span>
            {batch && <span className="muted">· دفعة {ordinalWord(batch.batchNo)} · صُرف {dayLabel(found.issuedOn)}</span>}
          </div>
        ) : bad ? (
          <div className="seal-found" data-bad>{bad}</div>
        ) : null}

        {changedElsewhere && <div className="banner danger" role="alert"><CircleAlert size={18} /><p>هذا الختم انسجّل من جهاز تاني وانت فاتحه<span>{found ? `${sealStatusInfo[found.status].label}${found.details ? ` — ${found.details}` : ''}` : ''}</span></p></div>}
        {draft.offer && <div className="seal-draft-offer">
          <div><b>إلك مسودة على هالختم</b><small>بتقدر ترجع للبيانات اللي عبّيتها على هالجهاز.</small></div>
          <Button variant="primary" onClick={restoreDraft}>متابعة</Button>
          <Button variant="ghost" onClick={draft.clear}>تجاهل</Button>
        </div>}
        <fieldset className="seal-draft-fields" disabled={!!draft.offer || busy} onChange={e=>{
          const input=e.nativeEvent.target
          if (input instanceof HTMLInputElement && input.getAttribute('aria-label') !== 'بحث في المهام') draft.edit()
        }}>
        {status==='used' && found?.technicianId && <TaskPicker key={found.sealNo} technician={data.names.get(found.technicianId) ?? 'الفني'} value={taskId} choices={candidates} selectedChoice={selectedTask} query={taskQuery} onSearch={setTaskQuery} loading={tasksLoading} error={linkError} onChange={applyChoice}/>}
        <div className="chips" role="radiogroup" aria-label="ما صار للختم">
          {outcomes.map((o) => (
            <Chip key={o.value} pressed={status === o.value} onClick={() => { draft.edit(); setStatus(o.value) }}>{o.label}</Chip>
          ))}
        </div>

        <label className="field">
          <span className="label">{status === 'used' ? 'تاريخ التركيب' : 'التاريخ'}</span>
          <input type="date" className="input" max={todayISO()} value={date} onChange={(e) => setDate(e.target.value)} />
        </label>

        {status === 'used' ? (
          <>
            {subs.map((v, i) => (
              <div key={i} className="seal-sub">
                <SubscriberField
                  label={i === 0 ? 'اسم المشترك (اختياري) · اكتب اسمين وبيطلع الطبلون' : `المشترك ${i + 1} على نفس الطبلون`}
                  value={v}
                  onChange={(x) => setSub(i, x)}
                  onPick={(x) => { draft.edit(); if (x.b && (i === 0 || !board.trim())) setBoard(x.b) }}
                  placeholder="مثل: محمد أحمد"
                />
                {i === 0 ? (
                  <button type="button" className="seal-sub-btn" onClick={addSub} title="الطبلون عليه أكثر من مشترك">
                    <Plus size={14} aria-hidden="true" />مشترك آخر
                  </button>
                ) : (
                  <button type="button" className="seal-sub-btn drop" onClick={() => dropSub(i)} aria-label={`شيل المشترك ${i + 1}`}>
                    <X size={14} aria-hidden="true" />شيل
                  </button>
                )}
              </div>
            ))}
            <label className="seal-field">
              <span className="label">رقم الطبلون</span>
              <input ref={boardBox} value={board} placeholder="361" onChange={(e) => setBoard(e.target.value)} />
            </label>
            {(() => {
              // Information only: a seal on this board before (the new one usually replaces it).
              const before = previousOnBoard(data.seals, board, found?.sealNo)
              const last = before[0]
              return last ? (
                <p className="seal-prev" role="status">
                  على هالطبلون ختم سابق <b className="num">{last.sealNo}</b>{last.usedOn ? <> من <span className="num">{dayLabel(last.usedOn)}</span></> : null}
                  {last.technicianId ? ` (${data.names.get(last.technicianId) ?? '—'})` : ''}
                  {before.length > 1 && <> و{before.length - 1} قبله</>}
                </p>
              ) : null
            })()}
            <div className="field">
              <span className="label">العمل</span>
              <div className="work-chips">
                {WORK_CHOICES.map((w) => (
                  <Chip key={w} pressed={workParts(work).includes(w)} onClick={() => { draft.edit(); setWork(toggleWork(work, w)) }}>{w}</Chip>
                ))}
              </div>
              <input className="input" value={work} placeholder="اضغط أكثر من عمل، أو اكتب العمل" onChange={(e) => setWork(e.target.value)} />
            </div>
            {line && <div className="details-preview">{line}</div>}
          </>
        ) : (
          <TextField label="ملاحظة (اختياري)" value={work} onChange={setWork} placeholder={status === 'damaged' ? 'تالف' : 'ضائع'} />
        )}
        </fieldset>
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
    </Dialog>

  )
}

// A seal can carry several jobs: the chips add and remove them from one line («تفتيش + إعادة شبك»).
const workParts = (work: string) => work.split(/\s*\+\s*/).map((p) => p.trim()).filter(Boolean)
const toggleWork = (work: string, w: string) => {
  const parts = workParts(work)
  return (parts.includes(w) ? parts.filter((p) => p !== w) : [...parts, w]).join(' + ')
}
