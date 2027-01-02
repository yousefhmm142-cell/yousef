import { baseOf, serverCopy } from './merge'
import type Dexie from 'dexie'
import { serverNow } from '../../lib/clock'
import type { Employee } from '../../types'
import type { Tone } from '../../ui/primitives'

// The life of every daily paper form that moved into the app (generation report, distribution
// sheet): typed on site as a draft, sent to the manager, then approved or returned with a reason.
// The server enforces the same steps (supabase/migrations, sheet_guard).

export type SheetStatus = 'draft' | 'submitted' | 'returned' | 'approved'

export interface SheetMeta {
  id: string
  status: SheetStatus
  createdBy: string
  submittedBy: string | null
  submittedAt: string | null
  approvedBy: string | null
  approvedAt: string | null
  returnedReason: string | null
  /** Sent while the phone had no internet; the manager sees a mark. */
  recordedOffline: boolean
  updatedAt: string
  /**
   * The updatedAt the server has. Any change on this device moves updatedAt on, so a sheet with
   * syncedAt !== updatedAt still has something to send (data/sync.ts). Unused in demo mode.
   */
  syncedAt?: string
  /** The server's copy this one was typed over, kept while there is still something to send. */
  base?: object
}

export const statusInfo: Record<SheetStatus, { label: string; tone: Tone }> = {
  draft: { label: 'قيد التعبئة', tone: 'neutral' },
  submitted: { label: 'مُغلق، بانتظار الاعتماد', tone: 'warn' },
  returned: { label: 'أُعيد فتحه', tone: 'danger' },
  approved: { label: 'مُغلق ومعتمد', tone: 'ok' },
}

export const isEditableStatus = (s: SheetStatus) => s === 'draft' || s === 'returned'

export const newId = () => crypto.randomUUID()

export const nowIso = () => serverNow().toISOString()

export function blankMeta(createdBy: string, now: string): Omit<SheetMeta, 'id'> {
  return {
    status: 'draft',
    createdBy,
    submittedBy: null,
    submittedAt: null,
    approvedBy: null,
    approvedAt: null,
    returnedReason: null,
    recordedOffline: false,
    updatedAt: now,
  }
}

export class SheetStateError extends Error {}

/** The part of a device table these steps need; any Dexie table of sheets fits it. */
interface SheetTable<T extends SheetMeta> {
  db: Dexie
  name: string
  get(id: string): PromiseLike<T | undefined>
  put(doc: T): PromiseLike<unknown>
}

/**
 * Saves typing on a draft; refuses once the sheet was sent, so a late autosave cannot undo a send.
 * A manager correcting a sent sheet passes `managerEdit`: the figures change, the status does not.
 */
export async function saveDraftIn<T extends SheetMeta>(table: SheetTable<T>, doc: T, managerEdit = false, shared?: { seen: T; join(stored: T): T }): Promise<T> {
  return await table.db.transaction('rw', table.name, async () => {
    const current = await table.get(doc.id)
    if (current && !isEditableStatus(current.status)) {
      if (!managerEdit) throw new SheetStateError('already_sent')
      // Only while it is still in the state the manager opened it in (a reopen or approval in between wins).
      if (current.status !== doc.status) throw new SheetStateError('changed')
    }
    // Others' figures that arrived since the screen last looked stay: only what was typed goes over them.
    const mine = current && shared ? shared.join(current) : doc
    // A day begun here remembers the blank form it started from, so that a default nobody chose
    // does not later beat what someone else did choose.
    const base = current ? baseOf(current) : shared && serverCopy(shared.seen)
    const saved: T = { ...mine, base, syncedAt: current?.syncedAt ?? mine.syncedAt, updatedAt: nowIso() }
    await table.put(saved)
    return saved
  })
}

export async function submitIn<T extends SheetMeta>(table: SheetTable<T>, doc: T, by: Employee, offline: boolean): Promise<T> {
  if (!isEditableStatus(doc.status)) throw new SheetStateError('already_sent')
  return await table.db.transaction('rw', table.name, async () => {
    const current = await table.get(doc.id)
    const sent: T = {
      ...doc,
      status: 'submitted',
      submittedBy: by.id,
      submittedAt: nowIso(),
      returnedReason: null,
      recordedOffline: offline,
      base: baseOf(current),
      syncedAt: current?.syncedAt ?? doc.syncedAt,
      updatedAt: nowIso(),
    }
    await table.put(sent)
    return sent
  })
}

async function transition<T extends SheetMeta>(table: SheetTable<T>, id: string, change: (doc: T) => T, from: SheetStatus[] = ['submitted']) {
  await table.db.transaction('rw', table.name, async () => {
    const doc = await table.get(id)
    if (!doc || !from.includes(doc.status)) throw new SheetStateError('changed')
    await table.put({ ...change(doc), base: baseOf(doc), updatedAt: nowIso() })
  })
}

export function approveIn<T extends SheetMeta>(table: SheetTable<T>, id: string, by: Employee) {
  return transition(table, id, (d) => ({ ...d, status: 'approved', approvedBy: by.id, approvedAt: nowIso() }))
}

export function returnIn<T extends SheetMeta>(table: SheetTable<T>, id: string, reason: string) {
  const text = reason.trim()
  if (!text) return Promise.reject(new SheetStateError('reason_needed'))
  // The manager reopens a closed day, even one already approved.
  return transition(table, id, (d) => ({ ...d, status: 'returned', returnedReason: text, approvedBy: null, approvedAt: null }), ['submitted', 'approved'])
}
