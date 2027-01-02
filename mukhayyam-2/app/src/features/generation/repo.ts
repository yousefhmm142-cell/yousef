import { firstMissingDay } from '../sheets/gap'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../data/db'
import { pullReference, syncSoon } from '../../data/sync'
import { getSupabase } from '../../data/supabase'
import { isDemo } from '../../config'
import { saveListItem } from '../../data/admin'
import { addDays, type ISODate } from '../../lib/dates'
import type { Employee } from '../../types'
import { approveIn, isEditableStatus, returnIn, saveDraftIn, SheetStateError, submitIn } from '../sheets/workflow'
import {
  mergeReport,
  defaultAlertSettings,
  type AlertSettings,
  type FuelType,
  type Generator,
  type SiteReport,
} from './model'

// Every read and write of the generation report goes through this file. Writes land on the
// device first; data/sync.ts then sends them to the server (real mode only).

export const bySortOrder = <T extends { sortOrder: number; id: number }>(a: T, b: T) => a.sortOrder - b.sortOrder || a.id - b.id

/** Kept under this name for the settings screen. */
export { SheetStateError as ReportStateError }

// ---------- Reading ----------
export function useGenerators(): Generator[] | undefined {
  return useLiveQuery(async () => (await db.generators.toArray()).sort(bySortOrder), [])
}

export function useFuelTypes(): FuelType[] | undefined {
  return useLiveQuery(async () => (await db.fuelTypes.toArray()).sort(bySortOrder), [])
}

export function useAlertSettings(): AlertSettings {
  return useLiveQuery(() => db.alertSettings.get(1), []) ?? defaultAlertSettings
}

/** undefined while loading, null when there is no report for that day. */
export function useReport(date: ISODate): SiteReport | null | undefined {
  return useLiveQuery(async () => (await readReport(date)) ?? null, [date])
}
export const readReport = (date: ISODate): PromiseLike<SiteReport | undefined> => db.siteReports.where('reportDate').equals(date).first()

/** Reports already sent before a day (waiting, returned or approved), newest first: the basis for averages and alerts. */
export function useHistoryBefore(date: ISODate, limit = 60): SiteReport[] | undefined {
  return useLiveQuery(
    async () =>
      (await db.siteReports.where('reportDate').below(date).reverse().toArray())
        .filter((r) => r.status !== 'draft')
        .slice(0, limit),
    [date, limit],
  )
}

export function useAllReports(): SiteReport[] | undefined {
  return useLiveQuery(async () => (await db.siteReports.orderBy('reportDate').reverse().toArray()), [])
}

/** The newest report that is not a draft; the manager opens on it. */
export function useLatestSentReport(): SiteReport | null | undefined {
  return useLiveQuery(
    async () =>
      (await db.siteReports.orderBy('reportDate').reverse().filter((r) => r.status !== 'draft').first()) ?? null,
    [],
  )
}

export function useEmployeeNames(): Map<string, string> {
  const rows = useLiveQuery(() => db.employees.toArray(), [])
  return new Map((rows ?? []).map((e) => [e.id, e.fullName]))
}

/** Earlier days (last two weeks) started or returned but not sent. */
export function useUnsentBefore(date: ISODate) {
  return useLiveQuery(
    async () =>
      (await db.siteReports.where('reportDate').between(addDays(date, -14), date).toArray())
        .filter((r) => isEditableStatus(r.status))
        .map((r) => ({ id: r.id, date: r.reportDate, status: r.status })),
    [date],
  )
}

/** The day that has to be sent before `date` (see sheets/gap.ts), or null. */
export function useMissingBefore(date: ISODate) {
  return useLiveQuery(async () => {
    const sent = await db.siteReports.where('status').anyOf('submitted', 'approved').toArray()
    return firstMissingDay(sent.map((r) => r.reportDate), date)
  }, [date])
}

export async function lastReportBefore(date: ISODate): Promise<SiteReport | null> {
  return (await db.siteReports.where('reportDate').below(date).last()) ?? null
}

// ---------- Writing ----------
export const saveDraft = (report: SiteReport, managerEdit = false, seen?: SiteReport) =>
  saveDraftIn<SiteReport>(db.siteReports, report, managerEdit, seen && { seen, join: (stored) => mergeReport(seen, report, stored) }).then((saved) => (syncSoon(), saved))
export const submitReport = (report: SiteReport, by: Employee, offline: boolean) =>
  submitIn<SiteReport>(db.siteReports, report, by, offline).then((sent) => (syncSoon(true), sent))
export const approveReport = (id: string, by: Employee) => approveIn<SiteReport>(db.siteReports, id, by).then(() => syncSoon(true))
export const returnReport = (id: string, reason: string) => returnIn<SiteReport>(db.siteReports, id, reason).then(() => syncSoon(true))

// ---------- Settings: generators ----------
/**
 * Adds or edits a generator; returns its id. The site employee may do this too, straight from the
 * day's report (save_generator on the server checks who is asking).
 */
export async function saveGenerator(input: Omit<Generator, 'id' | 'sortOrder'> & { id?: number }): Promise<number> {
  const name = input.name.trim()
  if (isDemo) {
    await saveListItem<Generator>(db.generators, 'generators', { ...input, name }, () => ({}))
    return input.id ?? (await db.generators.filter((g) => g.name === name).first())!.id
  }
  const sb = getSupabase()
  if (!sb) throw new SheetStateError('offline')
  if (!navigator.onLine) throw new SheetStateError('offline')
  const all = await db.generators.toArray()
  if (all.some((g) => g.name === name && g.id !== input.id)) throw new SheetStateError('duplicate_name')
  const { data, error, status } = await sb.rpc('save_generator', {
    p_id: input.id ?? null,
    p_name: name,
    p_brand: input.brand,
    p_model: input.model,
    p_capacity_kva: input.capacityKva,
    p_liters_per_hour: input.litersPerHour,
    p_is_active: input.isActive,
  })
  if (error) {
    if (status === 0 || !error.code) throw new SheetStateError('offline')
    if (error.code === '23505') throw new SheetStateError('duplicate_name')
    if (error.code === '42501' || error.message === 'not_allowed') throw new SheetStateError('not_allowed')
    throw new SheetStateError('unknown')
  }
  try {
    await pullReference()
  } catch {
    // Saved on the server; this phone catches up on the next round.
  }
  return data as number
}
