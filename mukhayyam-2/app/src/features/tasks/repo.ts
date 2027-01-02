import { useLiveQuery } from 'dexie-react-hooks'
import { isDemo } from '../../config'
import { ensureDemoData } from '../../data/demo'
import { db } from '../../data/db'
import { flushActions, getActions, onActionsSent, runOrQueue, takeSentRow } from '../../data/actions'
import { getSupabase } from '../../data/supabase'
import { todayISO } from '../../lib/dates'
import { composeDetails } from '../seals/model'
import { serverNow } from '../../lib/clock'
import { bySortOrder } from '../generation/repo'
import { SheetStateError } from '../sheets/workflow'
import type { Channel, NewTask, Task, TaskPriority, TaskStatus, TaskType } from './model'
import { theTask } from './model'

// Tasks live on the server; this device keeps a copy for reading (also offline). Creating,
// sending and cancelling need internet, since the order goes out by WhatsApp or SMS anyway.
// Demo mode keeps everything on this device.

interface TaskRow {
  id: string
  updated_at?: string
  number: number
  task_type_id: number
  assignee_id: string | null
  assignee_ids?: string[]
  created_by: string | null
  details: string | null
  subscriber_name: string | null
  subscriber_phone: string | null
  zone_id: number | null
  location_text: string | null
  priority: TaskPriority
  expected_minutes: number
  status: TaskStatus
  sent_at: string | null
  seen_at: string | null
  started_at: string | null
  completed_at: string | null
  cancelled_at: string | null
  completed_work?: string
  used_seals?: number[]
  completion_notes: string | null
  cancel_reason: string | null
  link_token: string
  created_at: string
}

export const taskFromRow = (r: TaskRow): Task => ({
  id: r.id,
  number: r.number,
  typeId: r.task_type_id,
  assigneeId: r.assignee_id,
  assigneeIds: r.assignee_ids,
  createdBy: r.created_by,
  details: r.details ?? '',
  subscriberName: r.subscriber_name ?? '',
  subscriberPhone: r.subscriber_phone,
  zoneId: r.zone_id,
  location: r.location_text ?? '',
  priority: r.priority,
  expectedMinutes: r.expected_minutes,
  status: r.status,
  sentAt: r.sent_at,
  seenAt: r.seen_at,
  startedAt: r.started_at,
  completedAt: r.completed_at,
  cancelledAt: r.cancelled_at,
  completionNotes: r.completion_notes ?? '',
  usedSeals: r.used_seals ?? [],
  completedWork:r.completed_work ?? '',
  cancelReason: r.cancel_reason ?? '',
  linkToken: r.link_token,
  createdAt: r.created_at,
})

function online() {
  const sb = getSupabase()
  if (!sb) throw new SheetStateError('unknown')
  if (!navigator.onLine) throw new SheetStateError('offline')
  return sb
}

function check(error: { code?: string; message?: string } | null, status: number) {
  if (!error) return
  throw new SheetStateError(status === 0 || !error.code ? 'offline' : error.message || 'unknown')
}

// ---------- Reading ----------
export function useTasks(): Task[] | undefined {
  return useLiveQuery(async () => (await db.tasks.toArray()).sort((a, b) => b.number - a.number), [])
}

export function useTaskTypes(): TaskType[] | undefined {
  return useLiveQuery(async () => (await db.taskTypes.toArray()).sort(bySortOrder), [])
}

/**
 * Brings the open tasks and the last 120 days from the server (enough for monthly reports). The first look (and
 * one every 10 minutes, which also drops what left the window) reads everything; in between only the tasks that
 * changed since the last look are fetched, so a refresh after every action or every 10 seconds stays small.
 */
let lastSeen: string | null = null
let lastFull = 0
const FULL_EVERY_MS = 10 * 60_000
export async function refreshTasks(opts: { full?: boolean } = {}): Promise<boolean> {
  if (isDemo) return true
  const sb = getSupabase()
  if (!sb || !navigator.onLine) return false
  // What was written without internet goes up first; anything still waiting stays on screen.
  await flushActions()
  // What this device had before asking: only these can be found to have left the list.
  const known = new Set(await db.tasks.toCollection().primaryKeys())
  const full = opts.full === true || !lastSeen || Date.now() - lastFull > FULL_EVERY_MS
  const since = new Date(Date.now() - 120 * 86_400_000).toISOString()
  const raw:TaskRow[]=[]
  for(let offset=0;;offset+=1000) {
    let q = sb.from('tasks').select('*')
    q = full ? q.or(`status.not.in.(done,cancelled),created_at.gte.${since}`).order('number',{ascending:false}).order('id') : q.gte('updated_at', lastSeen!).order('updated_at',{ascending:true}).order('id')
    const {data,error}=await q.range(offset,offset+999)
    if(error || !data)return false
    raw.push(...data as TaskRow[])
    if(data.length<1000)break
  }
  const rows=[...new Map(raw.map(row=>[row.id,taskFromRow(row)])).values()]
  const newest = raw.reduce<string | null>((m, r) => (r.updated_at && (!m || r.updated_at > m) ? r.updated_at : m), null)
  await db.transaction('rw', db.tasks, db.meta, async () => {
    // Read now, not before the download: on a slow line something is often written here meanwhile,
    // and the older copy that arrives must neither take it off the screen nor turn it back.
    const waiting = new Set((await getActions()).filter((a) => a.table === 'tasks' || a.table === 'task_complete_seals' || a.table === 'outgoing_messages')
      .map((a) => String(a.table === 'outgoing_messages' ? a.row?.task_id : (a.row?.id ?? a.rowId))))
    if (full) {
      const keep = new Set(rows.map((r) => r.id))
      await db.tasks.bulkDelete([...known].filter((id) => !keep.has(id) && !waiting.has(id)))
    }
    await db.tasks.bulkPut(rows.filter((r) => !waiting.has(r.id)))
  })
  if (full) { lastFull = Date.now(); lastSeen = newest ?? new Date(Date.now() - 60_000).toISOString() }
  else if (newest) lastSeen = newest
  return true
}

// ---------- Manager's actions ----------
const randomToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_')
}

export async function createTask(input: NewTask, createdBy: string): Promise<Task> {
  if (isDemo) {
    const number = Math.max(0, ...(await db.tasks.toArray()).map((t) => t.number)) + 1
    const task: Task = {
      ...input,
      id: crypto.randomUUID(),
      number,
      createdBy,
      status: 'new',
      sentAt: null,
      seenAt: null,
      startedAt: null,
      completedAt: null,
      cancelledAt: null,
      completionNotes: '',
      cancelReason: '',
      linkToken: randomToken(),
      createdAt: serverNow().toISOString(),
    }
    await db.tasks.put(task)
    return task
  }
  // The id and the link are made here, so the task (and its link in an SMS) exist even without internet.
  const id = crypto.randomUUID()
  const linkToken = randomToken()
  const row = {
    id,
    link_token: linkToken,
    task_type_id: input.typeId,
    assignee_id: input.assigneeId,
    assignee_ids: input.assigneeIds ?? (input.assigneeId ? [input.assigneeId] : []),
    details: input.details.trim() || null,
    subscriber_name: input.subscriberName.trim() || null,
    subscriber_phone: input.subscriberPhone || null,
    zone_id: input.zoneId,
    location_text: input.location.trim() || null,
    priority: input.priority,
    expected_minutes: input.expectedMinutes,
  }
  const local: Task = {
    ...input, id, number: 0, createdBy, status: 'new', sentAt: null, seenAt: null, startedAt: null, completedAt: null, cancelledAt: null,
    completionNotes: '', cancelReason: '', linkToken, createdAt: serverNow().toISOString(),
  }
  const how = await queued(() => runOrQueue({ table: 'tasks', op: 'insert', row, label: `مهمة ${input.subscriberName || ''}`.trim() }, () => db.tasks.put(local).then(() => undefined)))
  if (how === 'sent') await reload(id)
  return (await db.tasks.get(id)) ?? local
}

/** The server said no (not «no internet»): the same message as before. */
async function queued<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch {
    throw new SheetStateError('unknown')
  }
}

/** Atomic assignment for a notification that might have gone stale while open. */
export async function assignFromPreparation(task: Task, assigneeIds: string[], priority: Task['priority'], expectedMinutes: number): Promise<Task> {
  const sb = getSupabase()
  if (!sb || !navigator.onLine) throw new SheetStateError('offline')
  // A task just prepared on a weak line may not be on the server yet.
  await flushActions()
  const res = await sb.from('tasks')
    .update({ assignee_id: assigneeIds[0], assignee_ids: assigneeIds, priority, expected_minutes: expectedMinutes })
    .eq('id', task.id).eq('status', 'new').is('assignee_id', null)
    .select('*').abortSignal(AbortSignal.timeout(12_000)).maybeSingle()
  let row = res.data as TaskRow | null
  if (res.error || !row) {
    // The save may have arrived and only the answer got lost: look before saying it failed.
    const now = await sb.from('tasks').select('*').eq('id', task.id).abortSignal(AbortSignal.timeout(12_000)).maybeSingle()
    const held = now.data as TaskRow | null
    const given = held?.assignee_ids?.length === assigneeIds.length && assigneeIds.every((id) => held.assignee_ids!.includes(id))
    if (given) row = held
    else check(res.error, res.status)
  }
  if (!row) throw new SheetStateError('assignment_changed')
  const updated = taskFromRow(row)
  await db.tasks.put(updated).catch(() => {})
  return updated
}

/** Gives a prepared task (or one not yet sent) to a technician. */
export async function assignTask(task: Task, assigneeId: string, priority: Task['priority'], expectedMinutes: number, assigneeIds: string[] = [assigneeId]): Promise<Task> {
  if (isDemo) {
    await db.tasks.update(task.id, { assigneeId, assigneeIds, priority, expectedMinutes, status: 'new', sentAt: null, seenAt: null })
    return (await db.tasks.get(task.id))!
  }
  const how = await queued(() => runOrQueue(
    { table: 'tasks', op: 'update', rowId: task.id, row: { assignee_id: assigneeId, assignee_ids: assigneeIds, priority, expected_minutes: expectedMinutes }, label: `تعيين مهمة ${task.number || ''}`.trim() },
    () => db.tasks.update(task.id, { assigneeId, assigneeIds, priority, expectedMinutes, status: 'new', sentAt: null, seenAt: null }).then(() => undefined),
  ))
  if (how === 'sent') await reload(task.id)
  else await db.tasks.update(task.id, { assigneeId, assigneeIds, priority, expectedMinutes })
  return (await db.tasks.get(task.id))!
}

/** Move the same task back to the prepared list; preserve every job field. */
export async function returnTaskToWaiting(task: Task): Promise<void> {
  const patch = { assigneeId: null, assigneeIds: [] as string[], status: 'new' as const, sentAt: null, seenAt: null }
  const local = () => db.tasks.update(task.id, patch).then(() => undefined)
  if (isDemo) { await local(); return }
  await queued(() => runOrQueue(
    { table: 'tasks', op: 'update', rowId: task.id, row: { assignee_id: null, assignee_ids: [] }, label: `إرجاع ${theTask(task)} لانتظار فني`, quiet: true },
    local, { background: true },
  ))
}

/** The office corrects a prepared task (still without a technician) instead of cancelling it and typing it again. */
export async function updatePreparedTask(task: Task, patch: { typeId: number; details: string; subscriberName: string; subscriberPhone: string | null; location: string }): Promise<void> {
  const local = () => db.tasks.update(task.id, patch).then(() => undefined)
  if (isDemo) { await local(); return }
  const row = {
    task_type_id: patch.typeId,
    details: patch.details.trim() || null,
    subscriber_name: patch.subscriberName.trim() || null,
    subscriber_phone: patch.subscriberPhone || null,
    location_text: patch.location.trim() || null,
  }
  await queued(() => runOrQueue({ table: 'tasks', op: 'update', rowId: task.id, row, label: `تعديل المهمة ${task.number || ''}`.trim(), quiet: true }, local, { background: true }))
}

/** Records that the order was handed to WhatsApp or the SMS app; the task becomes "sent". */
export async function recordSent(task: Task, channel: Channel, toPhone: string, body: string): Promise<void> {
  if (isDemo) {
    await db.tasks.update(task.id, { status: task.status === 'new' ? 'sent' : task.status, sentAt: task.sentAt ?? serverNow().toISOString() })
    return
  }
  const how = await queued(() => runOrQueue(
    { table: 'outgoing_messages', op: 'insert', row: { id: crypto.randomUUID(), task_id: task.id, channel, to_phone: toPhone, body }, label: `إرسال مهمة ${task.number || ''}`.trim() },
    () => db.tasks.update(task.id, { status: task.status === 'new' ? 'sent' : task.status, sentAt: task.sentAt ?? serverNow().toISOString() }).then(() => undefined),
  ))
  if (how === 'sent') await reload(task.id)
}

/** Cancellation needs only the confirmation in the task dialog, including when queued offline. */
export async function cancelTask(task: Task): Promise<void> {
  if (isDemo) {
    await db.tasks.update(task.id, { status: 'cancelled', cancelReason: '', cancelledAt: serverNow().toISOString() })
    return
  }
  await queued(() => runOrQueue(
    { table: 'tasks', op: 'update', rowId: task.id, row: { status: 'cancelled', cancel_reason: null }, label: `إلغاء مهمة ${task.number || ''}`.trim(), quiet: true },
    () => db.tasks.update(task.id, { status: 'cancelled', cancelReason: '', cancelledAt: serverNow().toISOString() }).then(() => undefined),
    { background: true },
  ))
}

/** The technician has no smartphone: the office marks his task done (also without internet). */
export async function markDone(task: Task): Promise<void> {
  const now = serverNow().toISOString()
  if (isDemo) {
    await db.tasks.update(task.id, { status: 'done', startedAt: task.startedAt ?? now, completedAt: now })
    return
  }
  await queued(() => runOrQueue(
    { table: 'tasks', op: 'update', rowId: task.id, row: { status: 'done', device_time: now, recorded_offline: !navigator.onLine }, label: `إنجاز مهمة ${task.number || ''}`.trim(), quiet: true },
    () => db.tasks.update(task.id, { status: 'done', startedAt: task.startedAt ?? now, completedAt: now }).then(() => undefined),
    { background: true },
  ))
}

onActionsSent(refreshTasks)

/**
 * Keeps the tasks of everyone in step: the server tells this device the moment a task is written, and the list is read again
 * (only what changed). The timed refresh in the pages stays as the safety net. Returns the function that stops it.
 */
export function watchTasksLive(): () => void {
  const sb = getSupabase()
  if (isDemo || !sb) return () => {}
  let nudge: number | undefined
  const soon = () => { window.clearTimeout(nudge); nudge = window.setTimeout(() => void refreshTasks(), 200) }
  const ch = sb.channel(`m2-tasks-${crypto.randomUUID()}`).on('postgres_changes', { event: '*', schema: 'public', table: 'tasks' }, soon)
  try { ch.subscribe() } catch { /* the timed refresh covers it */ }
  return () => { window.clearTimeout(nudge); void sb.removeChannel(ch) }
}

/** Reads one task again: from the answer the server already gave to the write, or with one small request. */
export async function reload(id: string) {
  const sent = takeSentRow('tasks', id)
  if (sent) { await db.tasks.put(taskFromRow(sent as unknown as TaskRow)); return }
  const sb = getSupabase()
  if (!sb) return
  const { data } = await sb.from('tasks').select('*').eq('id', id).maybeSingle()
  if (data) await db.tasks.put(taskFromRow(data as TaskRow))
}

// ---------- The technician's link (no sign-in) ----------
export interface LinkTask {
  shared?: boolean;
  number: number
  type: string
  assignee: string
  details: string | null
  subscriber_name: string | null
  subscriber_phone: string | null
  zone: string | null
  location: string | null
  priority: TaskPriority
  expected_minutes: number
  status: TaskStatus
  sent_at: string | null
  started_at: string | null
  completed_at: string | null
  completion_notes: string | null
  /** Materials recorded for this task. */
  materials?: Array<{ name: string; unit: string; qty: number }>
}

async function demoLinkTask(token: string): Promise<LinkTask | null> {
  const t = await db.tasks.where('linkToken').equals(token).first()
  if (!t) return null
  const [type, who, zone] = await Promise.all([db.taskTypes.get(t.typeId), t.assigneeId ? db.employees.get(t.assigneeId) : undefined, t.zoneId ? db.zones.get(t.zoneId) : undefined])
  return {
    number: t.number,
    type: type?.name ?? 'مهمة',
    assignee: who?.fullName ?? '',
    shared: (t.assigneeIds?.length ?? 0)>1,
    details: t.details || null,
    subscriber_name: t.subscriberName || null,
    subscriber_phone: t.subscriberPhone,
    zone: zone?.name ?? null,
    location: t.location || null,
    priority: t.priority,
    expected_minutes: t.expectedMinutes,
    status: t.status,
    sent_at: t.sentAt,
    started_at: t.startedAt,
    completed_at: t.completedAt,
    completion_notes: t.completionNotes || null,
    materials: [],
  }
}

/** null: no such task. Opening it marks it seen. */
export async function openTaskLink(token: string): Promise<LinkTask | null> {
  if (isDemo) {
    // A phone opening the sheet or the link for the first time: the sample data may still be loading.
    await ensureDemoData()
    const t = await db.tasks.where('linkToken').equals(token).first()
    if (t && (t.status === 'new' || t.status === 'sent')) await db.tasks.update(t.id, { status: 'seen', seenAt: serverNow().toISOString() })
    return demoLinkTask(token)
  }
  const sb = online()
  const { data, error, status } = await sb.rpc('task_link_view', { p_token: token })
  check(error, status)
  return (data as LinkTask | null) ?? null
}

export async function actOnTaskLink(token: string, action: 'start' | 'done', notes = ''): Promise<LinkTask | null> {
  if (isDemo) {
    // A phone opening the sheet or the link for the first time: the sample data may still be loading.
    await ensureDemoData()
    const t = await db.tasks.where('linkToken').equals(token).first()
    if (!t) throw new SheetStateError('not_found')
    if ((t.assigneeIds?.length ?? 0)>1) throw new SheetStateError('office_completes_shared')
    if (t.status === 'cancelled') throw new SheetStateError('cancelled')
    const now = serverNow().toISOString()
    const started = t.startedAt ?? now
    if (action === 'start' && t.status !== 'done') await db.tasks.update(t.id, { status: 'in_progress', startedAt: started })
    if (action === 'done' && t.status !== 'done') {
      await db.tasks.update(t.id, { status: 'done', startedAt: started, completedAt: now, completionNotes: notes.trim() })
    }
    return demoLinkTask(token)
  }
  const sb = online()
  const { data, error, status } = await sb.rpc('task_link_act', {
    p_token: token,
    p_action: action,
    p_notes: notes.trim() || null,
    p_materials: [],
  })
  check(error, status)
  return (data as LinkTask | null) ?? null
}

/** Only task-authorized office staff can send an assigned shared order from the subscription. */
export async function sendSharedTaskSms(task: Task, request: string): Promise<{sent:number;already:number;failed:Array<{phone:string;code:string}>;body:string}> {
  if (isDemo) return {sent:task.assigneeIds?.length ?? 0,already:0,failed:[],body:''}
  await flushActions()
  if((await getActions()).some(a=>a.table==='tasks' && String(a.row?.id??a.rowId)===task.id)) throw new SheetStateError('task_waiting_sync')
  const {data,error,status}=await online().rpc('task_send_shared_sms',{p_task:task.id,p_request:request,p_members:task.assigneeIds ?? (task.assigneeId ? [task.assigneeId] : [])})
  check(error,status)
  await reload(task.id).catch(()=>false)
  return data
}

export async function completeTaskWithSeals(task:Task,seals:number[],notes:string,work:string,board:string,operation:string) {
 const now=serverNow().toISOString()
 const local=async()=>{await db.tasks.update(task.id,{status:'done',completedAt:now,completionNotes:notes,completedWork:work,usedSeals:seals});for(const no of seals)await db.seals.update(no,{status:'used',usedOn:todayISO(),details:composeDetails({board,work,subscriber:task.subscriberName}),boardNo:board,taskId:task.id})}
 if(isDemo){await local();return}
 const outcome=await runOrQueue({table:'task_complete_seals',op:'rpc',rowId:task.id,row:{p_task:task.id,p_seals:seals,p_notes:notes,p_work:work,p_board:board,p_operation:operation,p_time:now,p_offline:!navigator.onLine},label:`إنجاز ${theTask(task)} وربط الأختام`},local)
 if(outcome==='sent'){await local();await refreshTasks()}
}
