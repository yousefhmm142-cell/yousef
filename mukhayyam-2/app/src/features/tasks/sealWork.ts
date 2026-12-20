import { useEffect, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../data/db'
import { isDemo } from '../../config'
import { getSupabase } from '../../data/supabase'
import type { ISODate } from '../../lib/dates'
import { WORK_CHOICES, splitDetails } from '../seals/model'
import type { Task, TaskType } from './model'

/** The words a job starts with; whatever follows is the subscriber (longest first, so «فك ساعة فحص» wins over «فك ساعة»). */
const WORK_STARTS = [
  'فحص ساعة', 'فك ساعة فحص', 'تركيب ساعة فحص', 'فك ساعة', 'تركيب ساعة', 'تبديل ساعة', 'فصل خدمة', 'فصل خط', 'فصل', 'إعادة خدمة', 'إعادة شبك', 'إعادة', 'اعادة',
  'إضافة مشترك', 'اضافة مشترك', 'تركيب اشتراك', 'نقل مشترك', 'رفع قدرة', 'تنزيل قدرة', 'تغذية طبلون', 'شد كابل', 'تفتيش', 'صيانة كابل', 'شبك غاطس', 'فصل غاطس',
].sort((a, b) => b.length - a.length)

/** «فك ساعة نوح كلاب» written without brackets: the job, and the subscriber who follows it. */
export function splitWorkSubscriber(work: string, subscriber: string): { work: string; subscriber: string } {
  if (subscriber || work.includes('+')) return { work, subscriber }
  const w = work.trim().replace(/\s+/g, ' ')
  for (const start of WORK_STARTS) {
    if (w === start) break
    if (w.startsWith(`${start} `)) return { work: start, subscriber: w.slice(start.length).trim() }
  }
  return { work, subscriber }
}

/** A seal as the server returns it for the statement. */
export interface SealWorkRow {
  task_id?: string | null
  seal_no: number
  technician_id: string
  used_on: string | null
  issued_on: string | null
  details: string
  board_no: string
}

/** One line of the statement: who, which day, which seals, and what he did with them. */
export interface SealWorkLine {
  taskId?: string | null
  date: ISODate
  techId: string
  tech: string
  seals: number[]
  board: string
  work: string
  subscriber: string
}

/** Search names without making spelling variants of Arabic letters or vowel marks a barrier. */
const searchName = (s: string) => s.normalize('NFKC').replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim().toLocaleLowerCase('ar')

export function filterSealWork(lines: SealWorkLine[], filters: { from?: ISODate | null; to?: ISODate | null; technician?: string; subscriber?: string }): SealWorkLine[] {
  const subscriber = searchName(filters.subscriber ?? '')
  return lines.filter((l) => (!filters.from || l.date >= filters.from) && (!filters.to || l.date <= filters.to)
    && (!filters.technician || l.techId === filters.technician)
    && (!subscriber || searchName(l.subscriber).includes(subscriber)))
}

/**
 * Lines in date order. The same technician on the same day with the same written work is one line
 * (several seals); everything else is its own line, and a name may come back as often as needed.
 */
export function buildSealWork(rows: SealWorkRow[], names: Map<string, string>): SealWorkLine[] {
  const lines = new Map<string, SealWorkLine>()
  for (const r of rows) {
    const date = (r.used_on ?? r.issued_on) as ISODate | null
    if (!date) continue
    const key = `${date}|${r.technician_id}|${r.task_id ?? ""}|${r.details.trim()}`
    const hit = lines.get(key)
    if (hit) {
      hit.seals.push(r.seal_no)
      continue
    }
    const d = splitDetails(r.details, r.board_no)
    const ws = splitWorkSubscriber(d.work, d.subscriber)
    lines.set(key, { taskId:r.task_id, date, techId: r.technician_id, tech: names.get(r.technician_id) ?? '—', seals: [r.seal_no], board: d.board, work: ws.work, subscriber: ws.subscriber })
  }
  const out = [...lines.values()]
  for (const l of out) l.seals.sort((a, b) => a - b)
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.tech.localeCompare(b.tech, 'ar') || a.seals[0]! - b.seals[0]!)
}

/** Seals per technician, most first. */
export function sealWorkTotals(lines: SealWorkLine[]): { tech: string; seals: number; jobs: number }[] {
  const m = new Map<string, { tech: string; seals: number; jobs: number }>()
  for (const l of lines) {
    const t = m.get(l.techId) ?? { tech: l.tech, seals: 0, jobs: 0 }
    t.seals += l.seals.length
    t.jobs += 1
    m.set(l.techId, t)
  }
  return [...m.values()].sort((a, b) => b.seals - a.seals || a.tech.localeCompare(b.tech, 'ar'))
}

// ---------- Seal work counted as tasks ----------
/** The «type» for seal work that matches none of the task types. */
export const SEAL_TYPE_ID = -1
const norm = (t: string) => t.replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim()

/**
 * Every line of the statement is one finished task for its technician on its day, of the type whose
 * name matches the work («تفتيش», «فك ساعة»…), or of «أعمال الأختام» when none does.
 */
/** An explicit type for each recorded work; unknown names remain visible instead of a generic seals bucket. */
function workTypes(types:TaskType[]) {
 const all=[...types]
 // Only short, known work names become columns. Numbers, subscribers and notes stay in details.
 const resolve=(name:string)=>{
  const label=name.trim().replace(/^(?:فك|تركيب)\s+ساعة\s+فحص/,'فحص ساعة')
  const known=[...all.map(t=>t.name),...WORK_CHOICES].sort((a,b)=>b.length-a.length)
  const canonical=known.find(w=>norm(label)===norm(w) || (w!=='صيانة' && w!=='صيانات عامة' && norm(label).startsWith(norm(w)+' '))) ?? 'صيانات عامة'
  const hit=all.find(t=>norm(t.name)===norm(canonical));if(hit)return hit.id
  let id=-2;while(all.some(t=>t.id===id))id--
  all.push({id,name:canonical,isActive:true,sortOrder:9999});return id
 }
 return {all,resolve}
}
export function sealWorkAsTasks(lines: SealWorkLine[], types: TaskType[]): { tasks: Task[]; types: TaskType[] } {
 const catalog=workTypes(types),tasks:Task[]=[]
 for(const l of lines){if(l.taskId)continue
  const parts=[...new Set(l.work.split(/\s*\+\s*/).map(w=>w.trim()).filter(Boolean))]
  for(const part of parts.length ? parts : ['عمل غير محدد']){
   tasks.push({id:`seal-${l.date}-${l.techId}-${l.seals[0]}-${tasks.length}`,number:0,typeId:catalog.resolve(part),assigneeId:l.techId,createdBy:null,usedSeals:l.seals,details:part,subscriberName:l.subscriber,subscriberPhone:null,zoneId:null,location:l.board,priority:'normal',expectedMinutes:0,status:'done',sentAt:null,seenAt:null,startedAt:null,completedAt:`${l.date}T12:00:00+02:00`,cancelledAt:null,completionNotes:'',cancelReason:'',linkToken:'',createdAt:`${l.date}T12:00:00+02:00`})
  }
 }
 return {tasks,types:catalog.all}
}
export function dailyWork(tasks:Task[],lines:SealWorkLine[],types:TaskType[]) {
 const known=new Set(tasks.flatMap(t=>t.usedSeals??[]))
 const independent=lines.map(l=>({...l,seals:l.seals.filter(n=>!known.has(n))})).filter(l=>l.seals.length>0)
 const sw=sealWorkAsTasks(independent,types),catalog=workTypes(sw.types)
 const expanded=tasks.flatMap(t=>{
  if(!t.completedWork?.trim())return [t]
  return [...new Set(t.completedWork.split(/\s*\+\s*/).filter(Boolean))].map((work,i)=>({...t,id:`${t.id}:work:${i}`,typeId:catalog.resolve(work),details:work}))
 })
 return {tasks:[...expanded,...sw.tasks],types:catalog.all}
}

/** The seal work of a period (or of everything), refreshed while the page is open. Empty when the server cannot be reached. */
export function useSealWorkState(from: ISODate | null, to: ISODate | null, names: Map<string, string> | undefined) {
 const links=useLiveQuery(async()=>(await db.tasks.toArray()).filter(t=>t.usedSeals?.length).map(t=>`${t.id}:${t.usedSeals!.join(',')}`).sort().join('|'),[])
 const [data,setData]=useState<{from:ISODate|null;to:ISODate|null;rows:SealWorkRow[];busy:boolean;error:string}>({from:null,to:null,rows:[],busy:true,error:''})
 useEffect(()=>{
  let live=true
  setData({from,to,rows:[],busy:true,error:''})
  const load=async()=>{
   const sb=getSupabase()
   if(isDemo){if(live)setData({from,to,rows:[],busy:false,error:''});return}
   if(!sb || !navigator.onLine){if(live)setData(d=>({...d,busy:false,error:'تعذّر تحديث أعمال الأختام. اتصل بالإنترنت قبل الطباعة.'}));return}
   try{
    const res=await sb.rpc('seal_work_statement',{p_from:from,p_to:to})
    if(!live)return
    if(res.error)throw res.error
    setData({from,to,rows:(res.data??[]) as SealWorkRow[],busy:false,error:''})
   }catch{if(live)setData(d=>({...d,busy:false,error:'تعذّر تحديث أعمال الأختام. حاول مرة ثانية.'}))}
  }
  void load()
  const timer=window.setInterval(()=>{if(document.visibilityState==='visible')void load()},60_000)
  window.addEventListener('online',load)
  return ()=>{live=false;window.clearInterval(timer);window.removeEventListener('online',load)}
 },[from,to,links])
 const current=data.from===from && data.to===to
 const lines=useMemo(()=>(current && names ? buildSealWork(data.rows,names):[]),[current,data.rows,names])
 return {lines,busy:!current || data.busy,error:current?data.error:''}
}
export function useSealWork(from:ISODate|null,to:ISODate|null,names:Map<string,string>|undefined):SealWorkLine[]{
 return useSealWorkState(from,to,names).lines
}
