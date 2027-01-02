import { rememberRejected } from './rejected'
// Writes made without internet (tasks, attendance corrections, the warehouse): kept on this device,
// shown at once, and sent to the server in the same order as soon as the internet is back.
// Every row carries its own id, so sending the same thing twice cannot make it twice.
import { isDemo } from '../config'
import { getMeta, setMeta } from './db'
import { getSupabase } from './supabase'

export interface Action {
  id: string
  table: string
  op: 'insert' | 'update' | 'delete' | 'rpc'
  /** insert/update: the columns */
  row?: Record<string, unknown>
  /** update/delete: which row */
  rowId?: string
  /** What it was, for the message if the server refuses it. */
  label: string
  /** Sent behind the scenes without the «وصل للخادم» message (the page shows its own state). */
  quiet?: boolean
}

const KEY = 'actions:queue'
const LIMIT_MS = 12_000
export const getActions = async () => (await getMeta<Action[]>(KEY)) ?? []
let lock: Promise<unknown> = Promise.resolve()
const locked = <T,>(job: () => Promise<T>): Promise<T> => {
  const run = lock.then(job, job)
  lock = run.catch(() => undefined)
  return run
}
const say = (text: string, tone: 'ok' | 'danger' = 'ok') => window.dispatchEvent(new CustomEvent('m2-toast', { detail: { text, tone } }))

/** Pages that must read again after what was waiting has gone up (tasks, attendance, warehouse). */
const refreshers = new Set<() => unknown>()
export const onActionsSent = (f: () => unknown) => { refreshers.add(f); return () => void refreshers.delete(f) }

// The row the server sent back for a write to `tasks`, kept for a moment so the page does not ask for it again.
const sentRows = new Map<string, Record<string, unknown>>()
export const takeSentRow = (table: string, id: string) => {
  const key = `${table}:${id}`
  const row = sentRows.get(key)
  sentRows.delete(key)
  return row
}

type Outcome = 'done' | 'offline' | 'refused'
async function send(a: Action, ms = LIMIT_MS): Promise<Outcome> {
  const sb = getSupabase()
  if (!sb) return 'offline'
  if(a.op==='rpc') {
    if(a.table!=='task_complete_seals' && a.table!=='generator_load_patch')return 'refused'
    const res=await sb.rpc(a.table,a.row).abortSignal(AbortSignal.timeout(ms))
    return !res.error ? 'done' : res.status===0 || !res.error.code ? 'offline' : 'refused'
  }
  const t = sb.from(a.table)
  const q = a.op === 'insert' ? t.insert(a.row!) : a.op === 'update' ? t.update(a.row!).eq('id', a.rowId!) : t.delete().eq('id', a.rowId!)
  const res = await q.select(a.table === 'tasks' ? '*' : 'id').abortSignal(AbortSignal.timeout(ms))
  // RLS can hide an update target without returning an error. Keep the refused intent.
  if (!res.error) {
    const first = (res.data as unknown as Array<Record<string, unknown>> | null)?.[0]
    if (a.table === 'tasks' && first && typeof first.id === 'string') { if (sentRows.size > 20) sentRows.clear(); sentRows.set(`tasks:${first.id}`, first) }
    return a.op === 'update' && !res.data?.length ? 'refused' : 'done'
  }
  if (res.status === 0 || !res.error.code) return 'offline'
  // Already there (sent before, the answer got lost on the way): nothing more to do.
  if (res.error.code === '23505' && a.op === 'insert' && a.row?.id) {
    const existing = await sb.from(a.table).select('id').eq('id', a.row.id).abortSignal(AbortSignal.timeout(ms)).maybeSingle()
    if (!existing.error && existing.data) return 'done'
    if (existing.status === 0) return 'offline'
  }
  return 'refused'
}

/**
 * Sends now when there is internet; otherwise (or when the line drops on the way) the change is made
 * on this device with `local` and kept to send later. Throws only when the server refuses it.
 */
export async function runOrQueue(a: Omit<Action, 'id'>, local: () => Promise<void>, opts: { background?: boolean } = {}): Promise<'sent' | 'queued'> {
  const action: Action = { ...a, id: crypto.randomUUID() }
  const waiting = (await getActions()).length > 0
  // background: kept here at once and sent behind the scenes (typing many readings never waits on the line).
  if (opts.background) {
    await local()
    await locked(async () => setMeta(KEY, [...(await getActions()), action]))
    if (!isDemo && navigator.onLine) void flushActions()
    return 'queued'
  }
  if (!isDemo && navigator.onLine && !waiting) {
    const r = await send(action)
    if (r === 'done') return 'sent'
    if (r === 'refused') throw new Error('refused')
  }
  await local()
  await locked(async () => setMeta(KEY, [...(await getActions()), action]))
  if (navigator.onLine && waiting) void flushActions()
  else say('انحفظ على جهازك · بانتظار الإنترنت، وبينرسل لحاله لما يرجع')
  return 'queued'
}

let flushing: Promise<void> | null = null
export function flushActions(): Promise<void> {
  if (flushing) return flushing
  let sent = 0
  const refused: string[] = []
  flushing = (async () => {
    if (isDemo || !getSupabase() || !navigator.onLine) return
    for (;;) {
      const a = (await getActions())[0]
      if (!a) break
      const r = await send(a, LIMIT_MS * 2)
      if (r === 'offline') break
      if (r === 'refused') {
        if (!(await rememberRejected({ source:'actions', id:a.id, label:a.label, code:'refused', payload:a as unknown as Record<string, unknown> }))) { say('سجل العمليات المرفوضة ممتلئ. راجعه من حسابي؛ العملية بعدها بالطابور.','danger'); break }
        refused.push(a.label)
      }
      else if (!a.quiet) sent++
      await locked(async () => setMeta(KEY, (await getActions()).filter((x) => x.id !== a.id)))
    }
  })().finally(() => { flushing = null })
  // Pages read again only once the line is free: their reading first asks for the line to be sent,
  // and doing that from inside the sending waited for itself — nothing was sent or read after that.
  return flushing.then(async () => {
    if (sent + refused.length === 0) return
    if (sent) say(`وصل للخادم ${sent} ${sent > 10 ? 'تعديلاً' : 'تعديلات'} انعملت بدون نت`)
    if (refused.length) say(`ما انقبل: ${refused.slice(0, 3).join('، ')}${refused.length > 3 ? '…' : ''}. راجعها من حسابي.`, 'danger')
    for (const f of refreshers) { try { await f() } catch { /* the page reads again on its next look */ } }
  })
}

export function startActions() {
  const go = () => void flushActions()
  window.addEventListener('online', go)
  window.setInterval(() => navigator.onLine && go(), 20_000)
  go()
}
