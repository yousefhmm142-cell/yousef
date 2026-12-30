import { useLiveQuery } from 'dexie-react-hooks'
import { isDemo } from '../../config'
import { db } from '../../data/db'
import { flushActions, getActions, onActionsSent, runOrQueue } from '../../data/actions'
import { allPages } from '../../data/pages'
import { getSupabase } from '../../data/supabase'
import { serverNow } from '../../lib/clock'
import type { WatchIntake, WatchPurpose, WatchStatus } from './model'

interface WatchRow {
  id: string; number: number; customer_name: string; customer_phone: string | null; customer_area: string | null; board_no: string | null; watch_no: string | null
  purpose: WatchPurpose; notes: string | null; status: WatchStatus; received_at: string; received_by: string | null
  testing_at: string | null; tested_at: string | null; tested_by: string | null
  reading_before: number | string | null; reading_after: number | string | null; test_notes: string | null
  installed_at: string | null; installed_by: string | null; install_note: string | null
  delivered_at: string | null; delivered_by: string | null
}
const num = (v: number | string | null) => (v === null || v === undefined ? null : Number(v))
const fromRow = (r: WatchRow): WatchIntake => ({
  id: r.id, number: r.number, customerName: r.customer_name, customerPhone: r.customer_phone, customerArea: r.customer_area ?? '', boardNo: r.board_no ?? '', watchNo: r.watch_no ?? '',
  purpose: r.purpose, notes: r.notes ?? '', status: r.status, receivedAt: r.received_at, receivedBy: r.received_by,
  testingAt: r.testing_at, testedAt: r.tested_at, testedBy: r.tested_by, readingBefore: num(r.reading_before), readingAfter: num(r.reading_after),
  testNotes: r.test_notes ?? '', installedAt: r.installed_at, installedBy: r.installed_by, installNote: r.install_note ?? '', deliveredAt: r.delivered_at, deliveredBy: r.delivered_by,
})

export function useWatches(): WatchIntake[] | undefined {
  return useLiveQuery(async () => (await db.watches.toArray()).sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)), [])
}

/** Brings all the watches from the server. Offline: the copy on this device stays. */
export async function refreshWatches(): Promise<boolean> {
  const sb = getSupabase()
  if (!sb || isDemo || !navigator.onLine) return false
  const data = await allPages<WatchRow>((from, to) => sb.from('watch_intakes').select('*').order('received_at', { ascending: false }).order('id').range(from, to).abortSignal(AbortSignal.timeout(15_000)))
  if (!data) return false
  const rows = data.map(fromRow)
  // The queue lives in another table: read it before the transaction (which only covers the watches).
  const waiting = new Set((await getActions()).filter((a) => a.table === 'watch_intakes').map((a) => a.rowId ?? String(a.row?.id ?? '')))
  try {
    await db.transaction('rw', db.watches, async () => {
      const keep = new Set(rows.map((r) => r.id))
      await db.watches.bulkDelete((await db.watches.toArray()).filter((w) => !keep.has(w.id) && !waiting.has(w.id)).map((w) => w.id))
      await db.watches.bulkPut(rows.filter((r) => !waiting.has(r.id)))
    })
  } catch { return false }
  return true
}
onActionsSent(() => { void refreshWatches() })

/** Sends what is waiting and then reads the list again (the quiet sends do not call the refreshers themselves). */
const kick = () => { void flushActions().then(() => refreshWatches()).catch(() => undefined) }

export interface NewWatch { customerName: string; customerPhone: string | null; customerArea: string; boardNo: string; watchNo: string; purpose: WatchPurpose; notes: string }

/** Writes down a watch received at the desk. The time is taken now (and kept even if it reaches the server later). */
export async function receiveWatch(input: NewWatch): Promise<WatchIntake> {
  const id = crypto.randomUUID()
  const receivedAt = serverNow().toISOString()
  const number = Math.max(0, ...(await db.watches.toArray()).map((w) => w.number)) + 1
  const local: WatchIntake = {
    id, number, customerName: input.customerName.trim(), customerPhone: input.customerPhone, customerArea: input.customerArea, boardNo: input.boardNo, watchNo: input.watchNo.trim(), purpose: input.purpose, notes: input.notes.trim(),
    status: 'received', receivedAt, receivedBy: null, testingAt: null, testedAt: null, testedBy: null, readingBefore: null, readingAfter: null, testNotes: '', installedAt: null, installedBy: null, installNote: '', deliveredAt: null, deliveredBy: null,
  }
  await db.watches.put(local)
  if (isDemo) return local
  const row = { id, customer_name: local.customerName, customer_phone: local.customerPhone, customer_area: local.customerArea || null, board_no: local.boardNo || null, watch_no: local.watchNo || null, purpose: input.purpose, notes: local.notes || null, received_at: receivedAt }
  // Kept on this device and sent behind the scenes: the form closes at once, never waiting on the line.
  await runOrQueue({ table: 'watch_intakes', op: 'insert', quiet: true, row, label: `استلام ساعة ${local.customerName}` }, async () => undefined, { background: true })
  kick()
  return local
}

/** A change to a watch: «عند الفحص», the readings of the test, handed back, or fixing what was written. */
export async function updateWatch(w: WatchIntake, patch: Partial<Pick<WatchIntake, 'customerName' | 'customerPhone' | 'customerArea' | 'boardNo' | 'watchNo' | 'purpose' | 'notes' | 'status' | 'readingBefore' | 'readingAfter' | 'testNotes' | 'installNote'>>): Promise<void> {
  const now = serverNow().toISOString()
  const local: Partial<WatchIntake> = { ...patch }
  if (patch.status === 'testing') local.testingAt = w.testingAt ?? now
  if (patch.status === 'tested') local.testedAt = w.testedAt ?? now
  if (patch.status === 'installed') local.installedAt = w.installedAt ?? now
  if (patch.status === 'delivered') local.deliveredAt = w.deliveredAt ?? now
  await db.watches.update(w.id, local)
  if (isDemo) return
  const row: Record<string, unknown> = {}
  if (patch.customerName !== undefined) row.customer_name = patch.customerName.trim()
  if (patch.customerPhone !== undefined) row.customer_phone = patch.customerPhone
  if (patch.customerArea !== undefined) row.customer_area = patch.customerArea || null
  if (patch.boardNo !== undefined) row.board_no = patch.boardNo || null
  if (patch.watchNo !== undefined) row.watch_no = patch.watchNo.trim() || null
  if (patch.purpose !== undefined) row.purpose = patch.purpose
  if (patch.notes !== undefined) row.notes = patch.notes.trim() || null
  if (patch.status !== undefined) row.status = patch.status
  if (patch.readingBefore !== undefined) row.reading_before = patch.readingBefore
  if (patch.readingAfter !== undefined) row.reading_after = patch.readingAfter
  if (patch.installNote !== undefined) row.install_note = patch.installNote.trim() || null
  if (patch.testNotes !== undefined) row.test_notes = patch.testNotes.trim() || null
  await runOrQueue({ table: 'watch_intakes', op: 'update', quiet: true, rowId: w.id, row, label: `تعديل ساعة ${w.customerName}` }, async () => undefined, { background: true })
  kick()
}

/** Removes a watch record (also without internet: it goes to the server when the line is back). */
export async function deleteWatch(w: WatchIntake): Promise<void> {
  await db.watches.delete(w.id)
  if (isDemo) return
  await runOrQueue({ table: 'watch_intakes', op: 'delete', quiet: true, rowId: w.id, label: `حذف ساعة ${w.customerName}` }, async () => undefined, { background: true })
  kick()
}

/** The server tells this device the moment a watch is written by someone else. Returns the function that stops it. */
export function watchWatchesLive(): () => void {
  const sb = getSupabase()
  if (isDemo || !sb) return () => {}
  let nudge: number | undefined
  const soon = () => { window.clearTimeout(nudge); nudge = window.setTimeout(() => void refreshWatches(), 200) }
  const ch = sb.channel(`m2-watches-${crypto.randomUUID()}`).on('postgres_changes', { event: '*', schema: 'public', table: 'watch_intakes' }, soon)
  try { ch.subscribe() } catch { /* the timed refresh covers it */ }
  return () => { window.clearTimeout(nudge); void sb.removeChannel(ch) }
}
