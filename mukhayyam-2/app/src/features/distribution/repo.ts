import { firstMissingDay } from '../sheets/gap'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../data/db'
import { saveListItem } from '../../data/admin'
import { syncSoon } from '../../data/sync'
import { addDays, type ISODate } from '../../lib/dates'
import type { Employee } from '../../types'
import { bySortOrder } from '../generation/repo'
import { approveIn, isEditableStatus, returnIn, saveDraftIn, submitIn } from '../sheets/workflow'
import { mergeSheet, type DistributionSheet, type Zone } from './model'

// Every read and write of the distribution sheet goes through this file. Writes land on the
// device first; data/sync.ts then sends them to the server (real mode only).

export function useZones(): Zone[] | undefined {
  return useLiveQuery(async () => (await db.zones.toArray()).sort(bySortOrder), [])
}

/** undefined while loading, null when there is no sheet for that day. */
export function useSheet(date: ISODate): DistributionSheet | null | undefined {
  return useLiveQuery(async () => (await readSheet(date)) ?? null, [date])
}
export const readSheet = (date: ISODate): PromiseLike<DistributionSheet | undefined> => db.distributionSheets.where('sheetDate').equals(date).first()

export function useAllSheets(): DistributionSheet[] | undefined {
  return useLiveQuery(() => db.distributionSheets.orderBy('sheetDate').reverse().toArray(), [])
}

/** The newest sheet that is not a draft; the manager opens on it. */
export function useLatestSentSheet(): DistributionSheet | null | undefined {
  return useLiveQuery(
    async () => (await db.distributionSheets.orderBy('sheetDate').reverse().filter((s) => s.status !== 'draft').first()) ?? null,
    [],
  )
}

/** Earlier days (last two weeks) started or returned but not sent. */
export function useUnsentSheetsBefore(date: ISODate) {
  return useLiveQuery(
    async () =>
      (await db.distributionSheets.where('sheetDate').between(addDays(date, -14), date).toArray())
        .filter((s) => isEditableStatus(s.status))
        .map((s) => ({ id: s.id, date: s.sheetDate, status: s.status })),
    [date],
  )
}

/** The day that has to be sent before `date` (see sheets/gap.ts), or null. */
export function useMissingSheetBefore(date: ISODate) {
  return useLiveQuery(async () => {
    const sent = await db.distributionSheets.where('status').anyOf('submitted', 'approved').toArray()
    return firstMissingDay(sent.map((s) => s.sheetDate), date)
  }, [date])
}

export async function lastSheetBefore(date: ISODate): Promise<DistributionSheet | null> {
  return (await db.distributionSheets.where('sheetDate').below(date).last()) ?? null
}

export const saveSheetDraft = (sheet: DistributionSheet, managerEdit = false, seen?: DistributionSheet) =>
  saveDraftIn<DistributionSheet>(db.distributionSheets, sheet, managerEdit, seen && { seen, join: (stored) => mergeSheet(seen, sheet, stored) }).then((saved) => (syncSoon(), saved))
export const submitSheet = (sheet: DistributionSheet, by: Employee, offline: boolean) =>
  submitIn<DistributionSheet>(db.distributionSheets, sheet, by, offline).then((sent) => (syncSoon(true), sent))
export const approveSheet = (id: string, by: Employee) => approveIn<DistributionSheet>(db.distributionSheets, id, by).then(() => syncSoon(true))
export const returnSheet = (id: string, reason: string) => returnIn<DistributionSheet>(db.distributionSheets, id, reason).then(() => syncSoon(true))

// ---------- Settings: zones ----------
export async function saveZone(input: { id?: number; name: string; isActive: boolean }): Promise<void> {
  await saveListItem<Zone>(db.zones, 'zones', { ...input, name: input.name.trim() }, (z) => ({ name: z.name, is_active: z.isActive }))
}
