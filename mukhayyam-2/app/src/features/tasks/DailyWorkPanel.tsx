import {createPortal} from 'react-dom'
import {CalendarDays,ChevronRight,ChevronLeft,Printer,RotateCcw} from 'lucide-react'
import {TaskPrintSheet} from './TaskPrintSheet'
import {useMemo,useState} from 'react'
import {useLiveQuery} from 'dexie-react-hooks'
import {db} from '../../data/db'
import {addDays,todayISO,describeDay,type ISODate} from '../../lib/dates'
import {Dialog} from '../../ui/Dialog'
import {Button} from '../../ui/primitives'
import {dailyWork,useSealWorkState} from './sealWork'
import {useDayTasks} from './useDayTasks'
import {useTasks,useTaskTypes} from './repo'
import {isAssignedTo,isSharedTask,type Task} from './model'
import {toISODate} from '../../lib/dates'
import {ScrollTable} from '../../ui/ScrollTable'
export function DailyWorkPanel({initialDay=todayISO(),printPortal=false}:{initialDay?:ISODate;printPortal?:boolean}) {
 const [day,setPickedDay]=useState(initialDay),[detail,setDetail]=useState<{name:string;tasks:Task[]}|null>(null)
 const [reviewOpen,setReviewOpen]=useState(false)
 const setDay=(v:ISODate)=>{if(v>todayISO())return;setPickedDay(v);setDetail(null);setReviewOpen(false)}
 const cached=useTasks(),types=useTaskTypes(),people=useLiveQuery(()=>db.employees.toArray(),[])
 const rows=useDayTasks(day,cached),names=useMemo(()=>people?new Map(people.map(p=>[p.id,p.fullName])):undefined,[people]),sealState=useSealWorkState(day,day,names),lines=sealState.lines
 const result=useMemo(()=>dailyWork(rows.rows.filter(t=>t.status==='done' && !!t.completedAt && toISODate(new Date(t.completedAt))===day),lines.filter(l=>l.date===day),types??[]),[rows.rows,lines,day,types])
 const techs=(people??[]).filter(p=>p.role==='technician' && (p.isActive || result.tasks.some(t=>isAssignedTo(t,p.id)))).sort((a,b)=>a.fullName.localeCompare(b.fullName,'ar'))
 const total=techs.reduce((sum,p)=>sum+result.tasks.filter(t=>isAssignedTo(t,p.id)).length,0)
 const contributors=techs.filter(p=>result.tasks.some(t=>isAssignedTo(t,p.id))).length
 const ready=rows.ready && !rows.busy && !rows.error && !sealState.busy && !sealState.error && !!names
 const taskSealNumbers=new Set(result.tasks.filter(t=>t.number>0).flatMap(t=>t.usedSeals??[]))
 const review=lines.filter(l=>l.date===day && !l.taskId)
  .map(l=>({...l,seals:l.seals.filter(n=>!taskSealNumbers.has(n))})).filter(l=>l.seals.length)
 const sealsFor=(t:Task)=>[...new Set([...(t.usedSeals??[]),...lines.filter(l=>l.taskId && l.taskId===t.id.replace(/:work:\d+$/,'')).flatMap(l=>l.seals)])]
 const hasShared=result.tasks.some(isSharedTask)
 const columns=result.types.filter(ty=>result.tasks.some(t=>t.typeId===ty.id))
 return <div className="daily-work-panel">
  <div className="daily-tools">
   <nav className="daily-daynav" aria-label="التنقّل بين أيام الإنجاز">
    <button type="button" className="daily-step" aria-label="اليوم السابق" title="اليوم السابق" onClick={()=>setDay(addDays(day,-1))}><ChevronRight size={22}/></button>
    <label className="daily-picked"><span><CalendarDays size={17} aria-hidden="true"/>{day===todayISO()?'اليوم':describeDay(day).weekday}</span><b className="num">{describeDay(day).date}</b><input aria-label="اختار يوم الإنجاز" onClick={e=>{try{e.currentTarget.showPicker?.()}catch{/* Native picker may be unavailable in older browsers. */}}} type="date" value={day} max={todayISO()} onChange={e=>{if(e.target.value)setDay(e.target.value)}} /></label>
    <button type="button" className="daily-step" aria-label="اليوم التالي" title="اليوم التالي" disabled={day>=todayISO()} onClick={()=>setDay(addDays(day,1))}><ChevronLeft size={22}/></button>
   </nav>
   <div className="daily-day-actions">
    <Button variant="ghost" icon={<RotateCcw size={16}/>} disabled={day===todayISO()} onClick={()=>setDay(todayISO())}>اليوم</Button>
    <Button variant="primary" icon={<Printer size={17}/>} disabled={!ready} onClick={()=>window.print()}>طباعة الكشف</Button>
   </div>
  </div>
  <p className="muted">الشغل المنجز بهاليوم فقط؛ الختم المربوط بمهمة ما بينحسب مرة ثانية. اضغط العدد لتشوف التفاصيل.</p>
  {sealState.error && <p className="banner warn">{sealState.error}</p>}
  {rows.error && <p className="banner warn">{rows.error}</p>}
  <div className="daily-total" aria-busy={rows.busy || sealState.busy}><div><span>مجموع أعمال الفنيين</span><strong className="num">{rows.busy || sealState.busy?'…':total}</strong></div><p>{describeDay(day).weekday} · {describeDay(day).date}{hasShared && <small>المهمة المشتركة محسوبة لكل فني شارك فيها.</small>}</p></div>
  {ready && <div className="daily-review">
   <span>{total} عمل محسوب · {contributors} فني شارك</span>
   {review.length ? <Button variant="secondary" aria-expanded={reviewOpen} onClick={()=>setReviewOpen(v=>!v)}>بحاجة لمراجعة · {review.length}</Button> : <span className="muted">ما في أختام غير مربوطة للمراجعة</span>}
  </div>}
  {ready && reviewOpen && !!review.length && <section className="daily-review-list" aria-label="أعمال الأختام للمراجعة">
   {review.map(l=><article key={l.seals.join('-')}><b>{l.tech} · {l.work || 'عمل غير محدد'}</b><span>{l.subscriber || 'بدون اسم مشترك'}{l.board && ` · طبلون ${l.board}`}</span><small>أختام مستخدمة بدون مهمة مرتبطة · {l.seals.join('، ')}</small></article>)}
  </section>}
  {rows.busy || sealState.busy ? <p role="status">جاري تحميل كشف اليوم…</p> : <ScrollTable label="كشف إنجاز الفنيين"><table className="report-table"><thead><tr><th>الفني</th>{columns.map(c=><th key={c.id}>{c.name}</th>)}<th>مجموع الأعمال</th></tr></thead><tbody>{techs.map(p=><tr key={p.id}><th>{p.fullName}</th>{columns.map(c=>{const own=result.tasks.filter(t=>isAssignedTo(t,p.id)&&t.typeId===c.id);return <td key={c.id}>{own.length?<button type="button" className="link-btn num" onClick={()=>setDetail({name:p.fullName,tasks:own})}>{own.length}</button>:'—'}</td>})}<td><Button variant="ghost" onClick={()=>setDetail({name:p.fullName,tasks:result.tasks.filter(t=>isAssignedTo(t,p.id))})}>{result.tasks.filter(t=>isAssignedTo(t,p.id)).length}</Button></td></tr>)}</tbody><tfoot><tr><th>المجموع الكلي</th>{columns.map(c=><td key={c.id} className="num">{techs.reduce((sum,p)=>sum+result.tasks.filter(t=>isAssignedTo(t,p.id)&&t.typeId===c.id).length,0)}</td>)}<td className="num">{total}</td></tr></tfoot></table></ScrollTable>}
  {detail && <Dialog open onClose={()=>setDetail(null)} title={`إنجاز ${detail.name}`}><div className="rows">{!detail.tasks.length && <p>ما في شغل منجز بهاليوم.</p>}{detail.tasks.map(t=>{const seals=sealsFor(t);return <article className="card" key={t.id}><b>{result.types.find(ty=>ty.id===t.typeId)?.name}{t.number>0?` · مهمة #${t.number}`:' · تسجيل المحاسبة'}</b><p>{t.subscriberName || 'بدون اسم مشترك'}</p><p>{seals.length?`${t.number>0?'الأختام المرتبطة (ضمن نفس العمل)':'الأختام المسجّلة'}: ${seals.join('، ')}`:'بدون ختم'}</p><p>{t.details}</p>{t.completionNotes && <p>{t.completionNotes}</p>}</article>})}</div></Dialog>}
  {printPortal ? createPortal(<TaskPrintSheet day={day} tasks={result.tasks} employees={people??[]} types={result.types} />,document.body) : <TaskPrintSheet day={day} tasks={result.tasks} employees={people??[]} types={result.types} />}
 </div>
}
