import { toISODate, type ISODate } from '../../lib/dates'
import { issuedLabel } from '../tasks/model'

/** Why the customer brought the watch (a meter). */
export type WatchPurpose = 'check' | 'new_subscription' | 'replace' | 'faulty' | 'other'
export type WatchStatus = 'received' | 'testing' | 'tested' | 'installed' | 'delivered'

export const PURPOSES: { key: WatchPurpose; label: string }[] = [
  { key: 'check', label: 'فحص ساعة' },
  { key: 'new_subscription', label: 'مشترك جديد (فحص ثم تركيب)' },
  { key: 'replace', label: 'تبديل ساعة' },
  { key: 'faulty', label: 'ساعة عطلانة' },
  { key: 'other', label: 'سبب آخر' },
]
export const purposeLabel = (p: WatchPurpose) => PURPOSES.find((x) => x.key === p)?.label ?? 'سبب آخر'

export const STATUS_LABEL: Record<WatchStatus, string> = {
  received: 'استُلمت',
  testing: 'عند الفحص',
  tested: 'تم فحصها',
  installed: 'تم تركيبها للمشترك',
  delivered: 'سُلّمت للزبون',
}

export interface WatchIntake {
  id: string
  number: number
  customerName: string
  customerPhone: string | null
  customerArea: string
  boardNo: string
  watchNo: string
  purpose: WatchPurpose
  notes: string
  status: WatchStatus
  receivedAt: string
  receivedBy: string | null
  testingAt: string | null
  testedAt: string | null
  testedBy: string | null
  readingBefore: number | null
  readingAfter: number | null
  testNotes: string
  installedAt: string | null
  installedBy: string | null
  installNote: string
  deliveredAt: string | null
  deliveredBy: string | null
}

/** «الأحد 21 ديسمبر 2026 · 10:02 ص» for a moment: the day, the date and the time. */
export const whenLabel = (iso: string | null): string => issuedLabel(iso) || '—'

/** Handed back to the customer, or installed for the new subscriber: nothing left to do. */
export const isClosed = (w: Pick<WatchIntake, 'status'>) => w.status === 'delivered' || w.status === 'installed'

/** The newest first; what is still with the office comes before what was handed back. */
export function sortWatches(list: WatchIntake[]): WatchIntake[] {
  return [...list].sort((a, b) => Number(isClosed(a)) - Number(isClosed(b)) || b.receivedAt.localeCompare(a.receivedAt))
}

/** Whether a watch matches what the office typed (name, phone, watch number, its number here). */
export function matchesWatch(w: WatchIntake, q: string): boolean {
  const t = q.trim().toLowerCase()
  if (!t) return true
  return [w.customerName, w.customerPhone ?? '', w.customerArea, w.boardNo, w.watchNo, String(w.number), `#${w.number}`, w.notes].some((x) => x.toLowerCase().includes(t))
}

/** The difference the test found (after minus before), or null when a reading is missing. */
export function readingDiff(w: Pick<WatchIntake, 'readingBefore' | 'readingAfter'>): number | null {
  return w.readingBefore === null || w.readingAfter === null ? null : Math.round((w.readingAfter - w.readingBefore) * 1000) / 1000
}

/** The day (YYYY-MM-DD) a watch was received. */
export const receivedDay = (w: Pick<WatchIntake, 'receivedAt'>): ISODate => toISODate(new Date(w.receivedAt))

/** The statement of a period: watches received from..to (empty = open end), oldest first, with the counts. */
export function watchStatement(list: WatchIntake[], o: { from: ISODate | ''; to: ISODate | ''; purpose?: WatchPurpose | 'all'; status?: WatchStatus | 'all' }) {
  const rows = list
    .filter((w) => {
      const d = receivedDay(w)
      return (!o.from || d >= o.from) && (!o.to || d <= o.to) && (!o.purpose || o.purpose === 'all' || w.purpose === o.purpose) && (!o.status || o.status === 'all' || w.status === o.status)
    })
    .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt))
  const byPurpose = PURPOSES.map((p) => ({ key: p.key, label: p.label, count: rows.filter((w) => w.purpose === p.key).length }))
  const byStatus = (Object.keys(STATUS_LABEL) as WatchStatus[]).map((s) => ({ key: s, label: STATUS_LABEL[s], count: rows.filter((w) => w.status === s).length }))
  return { rows, total: rows.length, byPurpose, byStatus }
}
