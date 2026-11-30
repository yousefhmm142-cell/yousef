import {dailyWorkColumns,dailyWorkLabel,dailyWorkRows} from './dailyWorkRows'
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
import {isSharedTask,type Task} from './model'
import {toISODate} from '../../lib/dates'
import {ScrollTable} from '../../ui/ScrollTable'
export function DailyWorkPanel({initialDay=todayISO(),printPortal=false}:{initialDay?:ISODate;printPortal?:boolean}) {
 const [day,setPickedDay]=useState(initialDay),[detail,setDetail]=useState<{name:string;tasks:Task[]}|null>(null)
 const [reviewOpen,setReviewOpen]=useState(false)
 const setDay=(v:ISODate)=>{if(v>todayISO())return;setPickedDay(v);setDetail(null);setReviewOpen(false)}
 const cached=useTasks(),types=useTaskTypes(),people=useLiveQuery(()=>db.employees.toArray(),[])
 const rows=useDayTasks(day,cached),names=useMemo(()=>people?new Map(people.map(p=>[p.id,p.fullName])):undefined,[people]),sealState=useSealWorkState(day,day,names),lines=sealState.lines
 const result=useMemo(()=>dailyWork(rows.rows.filter(t=>t.status==='done' && !!t.completedAt && toISODate(new Date(t.completedAt))===day),lines.filter(l=>l.date===day),types??[]),[rows.rows,lines,day,types])
 const techRows=useMemo(()=>dailyWorkRows(result.tasks,people??[],result.types),[result,people])
 const columns=useMemo(()=>dailyWorkColumns(techRows),[techRows])
 const total=techRows.reduce((sum,row)=>sum+row.tasks.length,0)
 const contributors=techRows.filter(row=>row.tasks.length).length
 const ready=rows.ready && !rows.busy && !rows.error && !sealState.busy && !sealState.error && !!names
 const taskSealNumbers=new Set(result.tasks.filter(t=>t.number>0).flatMap(t=>t.usedSeals??[]))
 const review=lines.filter(l=>l.date===day && !l.taskId)
  .map(l=>({...l,seals:l.seals.filter(n=>!taskSealNumbers.has(n))})).filter(l=>l.seals.length)
 const sealsFor=(t:Task)=>[...new Set([...(t.usedSeals??[]),...lines.filter(l=>l.taskId && l.taskId===t.id.replace(/:work:\d+$/,'')).flatMap(l=>l.seals)])]
 const hasShared=result.tasks.some(isSharedTask)
 const [showAll,setShowAll]=useState(false)
 const visibleRows=showAll ? techRows : techRows.filter(row=>row.tasks.length)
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
  {rows.busy || sealState.busy ? <p role="status">جاري تحميل كشف اليوم…</p> : <>
   {techRows.length>contributors && <div className="daily-table-tools">
    <Button variant="ghost" aria-pressed={showAll} onClick={()=>setShowAll(v=>!v)}>{showAll?'اعرض الفنيين اللي أنجزوا فقط':'اعرض كل الفنيين'}</Button>
   </div>}
   {visibleRows.length ? <div className="daily-matrix">
    <ScrollTable label="كشف إنجاز الفنيين"><table className="daily-matrix-table">
      <thead><tr><th scope="col">الفني</th>{columns.map(column=><th scope="col" key={column.label}>{column.label}</th>)}<th scope="col">المجموع</th></tr></thead>
      <tbody>{visibleRows.map(({employee,groups,tasks})=>{
       const work = new Map(groups.map(group=>[group.label,group.tasks]))
       return <tr key={employee.id}>
        <th scope="row">{employee.fullName}</th>
        {columns.map(({label})=>{
         const cell=work.get(label)
         return <td key={label}>{cell ? <button type="button" className="daily-matrix-number num"
          aria-label={`${employee.fullName}، ${label}، ${cell.length}`} onClick={()=>setDetail({name:employee.fullName,tasks:cell})}>{cell.length}</button> : <span className="muted">—</span>}</td>
        })}
        <td>{tasks.length ? <button type="button" className="daily-row-total num" aria-label={`تفاصيل أعمال ${employee.fullName}، ${tasks.length}`}
         onClick={()=>setDetail({name:employee.fullName,tasks})}>{tasks.length}</button> : '—'}</td>
       </tr>
      })}</tbody>
      <tfoot><tr><th scope="row">المجموع</th>{columns.map(column=><td className="num" key={column.label}>{column.total}</td>)}<td className="num">{total}</td></tr></tfoot>
    </table></ScrollTable>
   </div> : <p className="daily-table-empty muted">ما في شغل منجز مسجّل لهاليوم.</p>}
  </>}
  {detail && <Dialog open onClose={()=>setDetail(null)} title={`إنجاز ${detail.name}`}><div className="rows">{!detail.tasks.length && <p>ما في شغل منجز بهاليوم.</p>}{detail.tasks.map(t=>{const seals=sealsFor(t);return <article className="card" key={t.id}><b>{dailyWorkLabel(t,result.types.find(ty=>ty.id===t.typeId)?.name ?? '')}{t.number>0?` · مهمة #${t.number}`:' · تسجيل المحاسبة'}</b><p>{t.subscriberName || 'بدون اسم مشترك'}</p><p>{seals.length?`${t.number>0?'الأختام المرتبطة (ضمن نفس العمل)':'الأختام المسجّلة'}: ${seals.join('، ')}`:'بدون ختم'}</p><p>{t.details}</p>{t.completionNotes && <p>{t.completionNotes}</p>}</article>})}</div></Dialog>}
  {printPortal ? createPortal(<TaskPrintSheet day={day} tasks={result.tasks} employees={people??[]} types={result.types} />,document.body) : <TaskPrintSheet day={day} tasks={result.tasks} employees={people??[]} types={result.types} />}
 </div>
}
