import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useSyncExternalStore } from 'react'
import type { EntityTable, Table } from 'dexie'
import { isDemo } from '../config'
import { SHEET_SELECT, sheetFromRow, sheetToRows, type SheetRow } from '../features/distribution/remote'
import { mergeSheet, type DistributionSheet, type Zone } from '../features/distribution/model'
import { REPORT_SELECT, reportFromRow, reportToRows, type ReportRow } from '../features/generation/remote'
import { defaultMaintenancePlan, mergeReport, type AlertSettings, type FuelType, type Generator, type MaintenancePlan, type SiteReport } from '../features/generation/model'
import type { ChildRows } from '../features/sheets/remote'
import type { TaskType } from '../features/tasks/model'
import { scheduleFromRow, type ScheduleRow } from '../features/attendance/remote'
import type { Schedule } from '../features/attendance/rules'
import { same, serverCopy } from '../features/sheets/merge'
import { isEditableStatus, type SheetMeta, type SheetStatus } from '../features/sheets/workflow'
import { hasPage, isManagerRole, SITE_ROLES, usesSeals, type PageKey, type Employee, type Role } from '../types'
import { db, deleteMeta, getMeta, setMeta } from './db'
import { getSupabase } from './supabase'

// Keeps this device and the server in step, so a report typed on the operator's phone appears on
// the manager's laptop and an approval on the laptop appears on the phone.
//
// - Everything is saved on the device first; nothing waits for the network.
// - A sheet changed on this device (updatedAt moved past syncedAt) is sent in the same steps a
//   person takes: lines first while it is a draft, then "sent", or "approved" / "returned". The
//   server checks every step again (sheet_guard), so a phone can never skip one.
// - What changed on the server since the last look is brought back, except sheets that still have
//   unsent changes here.
// - When the server already moved on (for example the report was approved while an old copy was
//   being edited offline), the server's version wins and replaces the copy on this device.

type SheetDoc = SiteReport | DistributionSheet
export type SheetKind = 'generation' | 'distribution'

interface KindSpec {
  kind: SheetKind
  header: 'site_reports' | 'distribution_sheets'
  dateCol: 'report_date' | 'sheet_date'
  dateIndex: 'reportDate' | 'sheetDate'
  /** Who fills this sheet on site; everyone else who reads it is a manager or the admin. */
  fillers: Role[]
  readers: Role[]
  /** The page a manager can open for others to look at this kind. */
  page: PageKey
  table: Table<SheetDoc, string>
  select: string
  dateOf(doc: SheetDoc): string
  toRows(doc: SheetDoc): { header: Record<string, unknown>; children: ChildRows[] }
  fromRow(row: unknown): SheetDoc
  /** «mine» with what changed in «theirs» since «base» (see features/sheets/merge). */
  merge(base: object | undefined, mine: SheetDoc, theirs: SheetDoc): SheetDoc
}

const KINDS: KindSpec[] = [
  {
    kind: 'generation',
    header: 'site_reports',
    dateCol: 'report_date',
    dateIndex: 'reportDate',
    fillers: ['admin', 'manager', ...SITE_ROLES],
    readers: ['admin', 'manager', ...SITE_ROLES],
    page: 'generation',
    table: db.siteReports as unknown as Table<SheetDoc, string>,
    select: REPORT_SELECT,
    dateOf: (d) => (d as SiteReport).reportDate,
    toRows: (d) => reportToRows(d as SiteReport),
    fromRow: (r) => reportFromRow(r as ReportRow),
    merge: (b, mine, theirs) => mergeReport(b, mine as SiteReport, theirs as SiteReport),
  },
  {
    kind: 'distribution',
    header: 'distribution_sheets',
    dateCol: 'sheet_date',
    dateIndex: 'sheetDate',
    fillers: ['admin', 'manager', ...SITE_ROLES],
    readers: ['admin', 'manager', ...SITE_ROLES],
    page: 'distribution',
    table: db.distributionSheets as unknown as Table<SheetDoc, string>,
    select: SHEET_SELECT,
    dateOf: (d) => (d as DistributionSheet).sheetDate,
    toRows: (d) => sheetToRows(d as DistributionSheet),
    fromRow: (r) => sheetFromRow(r as SheetRow),
    merge: (b, mine, theirs) => mergeSheet(b, mine as DistributionSheet, theirs as DistributionSheet),
  },
]

export const hasUnsent = (d: SheetMeta) => d.syncedAt !== d.updatedAt

/** A sent sheet that reaches the server later than this is marked "sent without internet". */
const LATE_SEND_MS = 2 * 60_000
const PAGE = 500
/** How often a sheet being filled is checked while someone watches it (when Realtime is off). */
const LIVE_EVERY_MS = 8_000

// ---------- Errors ----------
export class SyncError extends Error {
  /** True for a lost or slow connection: the same step is simply tried again later. */
  readonly transient: boolean
  readonly code: string
  constructor(message: string, code: string, transient: boolean) {
    super(message)
    this.code = code
    this.transient = transient
  }
}

function toSyncError(error: PostgrestError, status: number): SyncError {
  const code = error.code ?? ''
  const transient = status === 0 || status >= 500 || code === '' || code.startsWith('PGRST3') || code === 'PGRST002'
  return new SyncError(error.message, code, transient)
}

async function run<T>(query: PromiseLike<{ data: T; error: PostgrestError | null; status: number }>): Promise<T> {
  let res: { data: T; error: PostgrestError | null; status: number }
  try {
    res = await query
  } catch (e) {
    throw new SyncError(e instanceof Error ? e.message : String(e), '', true)
  }
  if (res.error) throw toSyncError(res.error, res.status)
  return res.data
}

/** «The other device got there first»: read again and merge, then write. Not a refusal. */
class Busy extends SyncError {
  constructor(message = 'changed meanwhile', code = '') {
    super(message, code, true)
  }
}
const soon = (e: SyncError) => new Busy(e.message, e.code)

/** When each line was last written, as the server read it. */
function stampsOf(node: unknown, out = new Map<string, string>()): Map<string, string> {
  if (Array.isArray(node)) for (const n of node) stampsOf(n, out)
  else if (typeof node === 'object' && node !== null) {
    const o = node as Record<string, unknown>
    if (typeof o.id === 'string' && typeof o.updated_at === 'string') out.set(o.id, o.updated_at)
    for (const v of Object.values(o)) stampsOf(v, out)
  }
  return out
}

function client(): SupabaseClient {
  const sb = getSupabase()
  if (!sb) throw new SyncError('demo mode', 'demo', false)
  return sb
}

// ---------- Status for the screen ----------
export interface SyncState {
  phase: 'idle' | 'syncing' | 'error'
  /** Last time everything went through. */
  lastOkAt: string | null
  /** A sheet the server keeps refusing (not a connection problem). */
  problem: string | null
  /** Every such sheet, as «kind:date», for its own page to say so. */
  refused: string[]
}

let state: SyncState = { phase: 'idle', lastOkAt: null, problem: null, refused: [] }
const listeners = new Set<() => void>()
function setState(next: Partial<SyncState>) {
  state = { ...state, ...next }
  listeners.forEach((l) => l())
}

export function useSyncState(): SyncState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

/** Changes on this device not on the server yet (sheets and queued actions). */
export function usePendingCount(): number {
  return (
    useLiveQuery(async () => {
      if (isDemo) return 0
      const sheets = await Promise.all(KINDS.map((k) => k.table.filter(hasUnsent).count()))
      return sheets.reduce((a, b) => a + b, 0) + (await db.outbox.count()) + ((await getMeta<unknown[]>('seals:queue'))?.length ?? 0) + ((await getMeta<unknown[]>('actions:queue'))?.length ?? 0)
    }, []) ?? 0
  )
}

// ---------- Sending one sheet ----------
type RemoteHead = { id: string; status: SheetStatus } | null

/**
 * Sends the lines of one table under a sheet. With `had` (what the server holds now) only what differs
 * is written, box by box, so what someone else is typing at this moment is not written over. Returns
 * true when the table had to be written afresh (its lines' own lines are then gone with it).
 */
async function pushChildren(sb: SupabaseClient, sheetId: string, child: ChildRows, had?: ChildRows, stamps?: Map<string, string>): Promise<boolean> {
  const parents = child.parentIds ?? [sheetId]
  if (parents.length === 0) return false
  const before = new Map((had?.rows ?? []).map((r) => [r.id, r as Record<string, unknown>]))
  // A run removed from the middle renumbers the ones after it, and a number cannot be taken while
  // its old holder still has it: those tables are written as a whole.
  const renumbered = child.rows.some((r) => {
    const old = before.get(r.id)
    return old !== undefined && old.run_no !== (r as Record<string, unknown>).run_no
  })
  try {
    const keep = child.rows.map((r) => r.id)
    if (had && !renumbered) {
      const gone = had.rows.map((r) => r.id).filter((id) => !keep.includes(id))
      if (gone.length) await run(sb.from(child.table).delete().in('id', gone))
      const fresh = child.rows.filter((r) => !before.has(r.id))
      for (const row of child.rows as Array<Record<string, unknown> & { id: string }>) {
        const old = before.get(row.id)
        if (!old) continue
        const changed = Object.entries(row).filter(([key, v]) => !same(v, old[key]))
        if (!changed.length) continue
        const write = sb.from(child.table).update(Object.fromEntries(changed)).eq('id', row.id)
        const stamp = stamps?.get(row.id)
        // Only over the line as it was read: a line written since then is read and merged again first
        // (the hour boxes of a zone share one field).
        if (!stamp) await run(write)
        else if (!(await run(write.eq('updated_at', stamp).select('id')))?.length) throw new Busy()
      }
      if (fresh.length) await run(sb.from(child.table).upsert(fresh, { onConflict: 'id' }))
    } else {
      let del = sb.from(child.table).delete().in(child.parent, parents)
      if (keep.length) del = del.not('id', 'in', `(${keep.join(',')})`)
      await run(del)
      if (child.rows.length) await run(sb.from(child.table).upsert(child.rows, { onConflict: 'id' }))
    }
    return false
  } catch (e) {
    if (!(e instanceof SyncError) || e.code !== '23505') throw e
    // Another device wrote the same line a moment ago: writing the table afresh would wipe its
    // figures, so try again in a moment, when they can be read and merged.
    if (had && !renumbered) throw soon(e)
    // Runs took each other's numbers: start this table over for the sheet.
    await run(sb.from(child.table).delete().in(child.parent, parents))
    if (child.rows.length) await run(sb.from(child.table).insert(child.rows))
    return true
  }
}

/** The server's figures come into the copy here (what was changed here stays), and the result is kept. */
async function joinServer(spec: KindSpec, current: SheetDoc, theirs: SheetDoc): Promise<SheetDoc> {
  return await db.transaction('rw', spec.table, async () => {
    const local = (await spec.table.get(current.id)) ?? current
    const merged = { ...spec.merge(local.base, local, theirs), base: serverCopy(theirs) }
    await spec.table.put(merged)
    return merged
  })
}

/** Brings one sheet back from the server and puts it on this device in place of localId. */
async function takeServerCopy(spec: KindSpec, serverId: string, localId: string, pushed?: SheetDoc) {
  const sb = client()
  const row = await run(sb.from(spec.header).select(spec.select).eq('id', serverId).maybeSingle())
  await db.transaction('rw', spec.table, async () => {
    const local = await spec.table.get(localId)
    // Typed on more while this was being sent: keep that, take in the rest; the next round sends it.
    if (pushed && local && local.updatedAt !== pushed.updatedAt) {
      if (row) {
        const doc = spec.fromRow(row)
        await spec.table.put({ ...spec.merge(serverCopy(pushed), local, doc), base: serverCopy(doc) })
      }
      return
    }
    if (!row) {
      // Nothing on the server: nothing left to send either.
      if (local) await spec.table.put({ ...local, syncedAt: local.updatedAt })
      return
    }
    const doc = spec.fromRow(row)
    if (localId !== serverId) await spec.table.delete(localId)
    await spec.table.put({ ...doc, syncedAt: doc.updatedAt })
  })
}

async function pushSheet(spec: KindSpec, doc: SheetDoc, me: Employee): Promise<void> {
  const sb = client()
  const date = spec.dateOf(doc)
  const remote: RemoteHead = await run(
    sb.from(spec.header).select('id, status').eq(spec.dateCol, date).maybeSingle<{ id: string; status: SheetStatus }>(),
  )
  // By role, or because the manager gave this person the page (then they fill and send it too).
  const filler = spec.fillers.includes(me.role) || hasPage(me, spec.page)

  let current = doc
  if (remote && remote.id !== doc.id) {
    // The same day was started on another device.
    if (filler && isEditableStatus(remote.status) && doc.status !== 'approved') {
      current = { ...doc, id: remote.id } as SheetDoc
      await db.transaction('rw', spec.table, async () => {
        await spec.table.delete(doc.id)
        await spec.table.put(current)
      })
    } else {
      return takeServerCopy(spec, remote.id, doc.id)
    }
  }

  const remoteStatus = remote?.status ?? null

  // A manager both fills sheets and acts on them: approving or reopening a sent sheet is not filling.
  const managerAct =
    isManagerRole(me.role) &&
    ((remoteStatus === 'submitted' && (current.status === 'approved' || current.status === 'returned')) || (remoteStatus === 'approved' && current.status === 'returned'))

  // A manager correcting a sheet the site already sent: the figures go up, the status stays.
  const managerEdit = isManagerRole(me.role) && !!remoteStatus && !isEditableStatus(remoteStatus) && current.status === remoteStatus

  if (filler && !managerAct) {
    if (remoteStatus && !isEditableStatus(remoteStatus) && !managerEdit) {
      // Already sent or approved on the server: the server's copy is the true one.
      return takeServerCopy(spec, current.id, current.id)
    }
    // The sheet may hold what others wrote since this copy was read: take that in before sending,
    // so nobody's figures are sent over with an older blank.
    let theirs: SheetDoc | undefined
    let stamps: Map<string, string> | undefined
    if (remote) {
      const row = await run(sb.from(spec.header).select(spec.select).eq('id', current.id).maybeSingle())
      if (row) {
        stamps = stampsOf(row)
        theirs = spec.fromRow(row)
        current = await joinServer(spec, current, theirs)
      }
    }
    const { header, children } = spec.toRows(current)
    const { id, ...fields } = header
    // A day opened on the server this very moment holds nothing to remove; another device may be
    // adding its own lines to it right now.
    const before = theirs && spec.toRows(theirs)
    const had = before ? before.children : !remoteStatus ? children.map((c) => ({ ...c, rows: [] })) : undefined
    // Of the sheet's own fields, too, only what differs (the date goes always: every send must move updated_at).
    const own = before ? Object.fromEntries(Object.entries(fields).filter(([key, v]) => key === spec.dateCol || !same(v, before.header[key]))) : fields
    if (!remoteStatus) {
      await run(sb.from(spec.header).insert({ ...header, status: 'draft' })).catch((e: unknown) => {
        // Another device started the same day this very moment.
        throw e instanceof SyncError && e.code === '23505' ? soon(e) : e
      })
    }
    // Tables that hang on the sheet itself go together. Lines that hang on those lines (a run on its
    // zone or generator) go after them: sent together, a run could arrive first, be refused, and leave
    // the whole sheet unsent until a later try.
    let afresh = false
    for (const wave of [children.filter((c) => !c.parentIds), children.filter((c) => c.parentIds)]) {
      const results = await Promise.all(wave.map((child) => pushChildren(sb, current.id, child, afresh ? undefined : had?.find((h) => h.table === child.table), stamps)))
      afresh ||= results.some(Boolean)
    }
    // One write for the figures and (when it is being sent) the status. It also moves updated_at on, so other devices notice.
    if (current.status === 'submitted' && !managerEdit) {
      const late = current.submittedAt ? Date.now() - Date.parse(current.submittedAt) > LATE_SEND_MS : false
      await run(
        sb
          .from(spec.header)
          .update({ ...own, status: 'submitted', recorded_offline: current.recordedOffline || late, device_time: current.submittedAt })
          .eq('id', id),
      )
    } else {
      await run(sb.from(spec.header).update(own).eq('id', id))
    }
  } else if (managerAct) {
    await run(
      sb
        .from(spec.header)
        .update(current.status === 'approved' ? { status: 'approved' } : { status: 'returned', returned_reason: current.returnedReason })
        .eq('id', current.id),
    )
  }
  // Whatever happened, end with the server's copy: it carries the server times and names.
  await takeServerCopy(spec, current.id, current.id, current)
}

/** Sends one sheet, reading again when another device writes the same line between the reading and the writing. */
async function sendSheet(spec: KindSpec, doc: SheetDoc, me: Employee): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      // By day: the sheet may have taken the other device's id on an earlier try.
      return await pushSheet(spec, (await spec.table.where(spec.dateIndex).equals(spec.dateOf(doc)).first()) ?? doc, me)
    } catch (e) {
      if (!(e instanceof Busy) || attempt >= 4) throw e
    }
  }
}

// ---------- Bringing changes back ----------
async function pullSheets(spec: KindSpec) {
  const sb = client()
  const key = `pull:${spec.kind}`
  let cursor = await getMeta<string>(key)
  for (;;) {
    let q = sb.from(spec.header).select(spec.select).order('updated_at', { ascending: true }).limit(PAGE)
    if (cursor) q = q.gte('updated_at', cursor)
    const rows = await run(q) as unknown as Array<{ updated_at: string }>
    for (const row of rows) await applyRemote(spec, spec.fromRow(row))
    const last = rows.at(-1)?.updated_at
    const done = !last || rows.length < PAGE || last === cursor
    if (last) cursor = last
    if (done) break
  }
  if (cursor) await setMeta(key, cursor)
}

async function applyRemote(spec: KindSpec, doc: SheetDoc) {
  await db.transaction('rw', spec.table, async () => {
    const mine = await spec.table.get(doc.id)
    if (mine && mine.syncedAt === doc.updatedAt) return
    const here = mine ?? (await spec.table.where(spec.dateIndex).equals(spec.dateOf(doc)).first())
    if (here && hasUnsent(here)) {
      // Someone else is on the same day: their figures come in under what is still unsent here.
      if (isEditableStatus(here.status) && isEditableStatus(doc.status)) {
        const merged = { ...spec.merge(here.base, here, doc), base: serverCopy(doc), syncedAt: doc.updatedAt }
        if (here.id !== doc.id) await spec.table.delete(here.id)
        await spec.table.put(merged)
      }
      return
    }
    if (here && here.id !== doc.id) await spec.table.delete(here.id)
    await spec.table.put({ ...doc, syncedAt: doc.updatedAt })
  })
}

// ---------- Lists set by the admin: people, generators, zones, alert limits ----------
async function replaceAll<T extends { id: string | number }>(table: EntityTable<T, 'id'>, rows: T[]) {
  await db.transaction('rw', table, async () => {
    const existing = await table.toArray()
    const key = (list: T[]) => JSON.stringify([...list].sort((a, b) => String(a.id).localeCompare(String(b.id))))
    if (key(existing) === key(rows)) return
    const keepIds = new Set(rows.map((r) => r.id))
    await table.bulkDelete(existing.filter((e) => !keepIds.has(e.id)).map((e) => e.id) as Parameters<typeof table.bulkDelete>[0])
    await table.bulkPut(rows)
  })
}

interface EmployeeRow {
  id: string
  full_name: string
  phone: string | null
  role: Role
  is_active: boolean
  tracks_attendance: boolean
  auth_user_id: string | null
  schedule_id: number | null
  /** Only once update 7 is on the database. */
  job_title?: string | null
  wa_code?: 970 | 972
  can_seals?: boolean
  pages?: string[] | null
  deleted_at?: string | null
  seals_sheet?: string | null
}
interface ListRow { id: number; name: string; is_active: boolean; sort_order: number }
interface GeneratorRow extends ListRow { brand: string; model: string | null; capacity_kva: number | null; liters_per_hour: number | null }

export async function pullReference(): Promise<void> {
  const sb = client()
  const [people, generators, fuel, zones, settings, taskTypes, schedules] = await Promise.all([
    // '*' so this keeps working on a database that does not have the newer columns yet.
    run(sb.rpc('employee_directory')),
    run(sb.from('generators').select('id, name, brand, model, capacity_kva, liters_per_hour, is_active, sort_order')),
    run(sb.from('fuel_types').select('id, name, is_active, sort_order')),
    run(sb.from('zones').select('id, name, is_active, sort_order')),
    run(sb.from('app_settings').select('*').maybeSingle()),
    run(sb.from('task_types').select('id, name, is_active, sort_order')),
    run(sb.from('work_schedules').select('*')),
  ])
  await replaceAll<Employee>(
    db.employees,
    (people as EmployeeRow[]).map((r) => ({
      id: r.id,
      fullName: r.full_name,
      phone: r.phone,
      role: r.role,
      isActive: r.is_active,
      tracksAttendance: r.tracks_attendance,
      hasLogin: r.auth_user_id !== null,
      scheduleId: r.schedule_id,
      jobTitle: r.job_title ?? null,
      waCode: r.wa_code ?? 972,
      canSeals: r.can_seals ?? false,
      pages: r.pages ?? [],
      deletedAt: r.deleted_at ?? null,
      sealsSheet: r.seals_sheet ?? null,
    })),
  )
  await replaceAll<Generator>(
    db.generators,
    (generators as GeneratorRow[]).map((g) => ({
      id: g.id,
      name: g.name,
      brand: g.brand,
      model: g.model,
      capacityKva: g.capacity_kva === null ? null : Number(g.capacity_kva),
      litersPerHour: g.liters_per_hour === null ? null : Number(g.liters_per_hour),
      isActive: g.is_active,
      sortOrder: g.sort_order,
    })),
  )
  const list = (rows: ListRow[]) => rows.map((r) => ({ id: r.id, name: r.name, isActive: r.is_active, sortOrder: r.sort_order }))
  await replaceAll<FuelType>(db.fuelTypes, list(fuel as ListRow[]))
  await replaceAll<Zone>(db.zones, list(zones as ListRow[]))
  await replaceAll<TaskType>(db.taskTypes, list(taskTypes as ListRow[]))
  await replaceAll<Schedule>(db.schedules, (schedules as ScheduleRow[]).map(scheduleFromRow))
  if (settings) {
    const s = settings as Record<string, number | string>
    const n = (k: string) => Number(s[k])
    await replaceAll<AlertSettings>(db.alertSettings, [
      {
        id: 1,
        fuelDaysWarn: n('fuel_days_warn'),
        fuelDaysDanger: n('fuel_days_danger'),
        consumptionWarnPct: n('consumption_warn_pct'),
        consumptionDangerPct: n('consumption_danger_pct'),
        tempWarnC: n('temp_warn_c'),
        tempDangerC: n('temp_danger_c'),
        oilWarnBar: n('oil_warn_bar'),
        oilDangerBar: n('oil_danger_bar'),
        loadWarnPct: n('load_warn_pct'),
        loadDangerPct: n('load_danger_pct'),
        imbalanceWarnPct: n('imbalance_warn_pct'),
        imbalanceDangerPct: n('imbalance_danger_pct'),
        oilChangeWarnHours: n('oil_change_warn_hours'),
        oilChangeDueHours: n('oil_change_due_hours'),
        phaseVoltage: n('phase_voltage'),
        expectedWarnPct: n('expected_warn_pct') || 15,
        expectedDangerPct: n('expected_danger_pct') || 30,
        maintenancePlan: (s.maintenance_plan as unknown as MaintenancePlan | undefined) ?? defaultMaintenancePlan,
      },
    ])
  }
}

/** The site and the managers by role; anyone else when the manager opened this page for them. */
const canRead = (spec: KindSpec, who: Employee) => spec.readers.includes(who.role) || hasPage(who, spec.page)

// ---------- One full round ----------
let me: Employee | null = null
let running: Promise<void> | null = null
let again = false
let timer: number | undefined
let failures = 0
let lastReferenceAt = 0
const REFERENCE_EVERY_MS = 2 * 60_000

/** Sheets are sent one batch at a time, whether the round or the «send» button started it. */
let pushChain: Promise<unknown> = Promise.resolve()
const withPushLock = <T,>(job: () => Promise<T>): Promise<T> => {
  const run = pushChain.then(job, job)
  pushChain = run.catch(() => undefined)
  return run
}

/** Sends every sheet changed on this device, oldest day first. Returns the sheets the server refused («kind:date»); a connection problem is thrown. */
async function pushUnsent(who: Employee): Promise<string[]> {
  const refused: string[] = []
  for (const spec of KINDS) {
    if (!canRead(spec, who)) continue
    const unsent = (await spec.table.filter(hasUnsent).toArray()).sort((a, b) => spec.dateOf(a).localeCompare(spec.dateOf(b)))
    for (const doc of unsent) {
      try {
        await sendSheet(spec, doc, who)
      } catch (e) {
        if (e instanceof SyncError && e.transient) throw e
        // Refused by the server for a reason other than the connection: keep it here, report it, and carry on with the rest.
        console.error(`sync: ${spec.kind} ${spec.dateOf(doc)} refused`, e)
        refused.push(`${spec.kind}:${spec.dateOf(doc)}`)
      }
    }
  }
  return refused
}

async function round(): Promise<void> {
  if (!me) return
  const who = me
  setState({ phase: 'syncing' })
  let problem: string | null = null
  try {
    // 1. Send what changed here, oldest day first.
    const refused = await withPushLock(() => pushUnsent(who))
    problem = refused[0]?.split(':')[1] ?? null
    setState({ refused })
    // 2. Bring back what changed elsewhere. The lists (people, generators, zones...) rarely change and
    //    every edit to them refreshes them at once, so they are re-read every couple of minutes only.
    if (Date.now() - lastReferenceAt > REFERENCE_EVERY_MS) {
      await pullReference()
      lastReferenceAt = Date.now()
    }
    for (const spec of KINDS) if (canRead(spec, who)) await pullSheets(spec)
    if (await listsMissing()) {
      await pullReference()
      lastReferenceAt = Date.now()
    }
    if (isManagerRole(who.role) || who.role !== 'technician') {
      if (hasPage(who, 'tasks')) await (await import('../features/tasks/repo')).refreshTasks()
      if (hasPage(who, 'attendance')) await (await import('../features/attendance/repo')).refreshAttendance()
    }
    failures = 0
    setState({ phase: problem ? 'error' : 'idle', lastOkAt: new Date().toISOString(), problem })
  } catch (e) {
    failures++
    setState({ phase: 'error', problem })
    if (!(e instanceof SyncError && e.transient)) console.error('sync failed', e)
  }
}

/** Runs a round now (or right after the one in progress) and resolves when it is done. */
export function syncNow(): Promise<void> {
  if (isDemo || !me || !navigator.onLine) return Promise.resolve()
  if (running) {
    again = true
    return running
  }
  running = round().finally(() => {
    running = null
    if (again) {
      again = false
      schedule(0)
    } else {
      schedule(nextDelay())
    }
  })
  return running
}

/** Every 30 s while the app is open; after failures, waits longer (up to 2 minutes). */
function nextDelay() {
  return failures === 0 ? 30_000 : Math.min(120_000, 5_000 * 2 ** (failures - 1))
}

function schedule(ms: number) {
  window.clearTimeout(timer)
  if (!me) return
  timer = window.setTimeout(() => {
    if (document.visibilityState === 'visible' || ms < 30_000) void syncNow()
    else schedule(30_000)
  }, ms)
}

/** Called after every change on this device: sends it a moment later (typing) or at once (send, approve). */
export function syncSoon(urgent = false) {
  if (isDemo || !me) return
  // «Send»: the sheet goes up at once, without waiting for the round that may be busy bringing things back.
  if (urgent && navigator.onLine) {
    const who = me
    void withPushLock(() => pushUnsent(who)).catch(() => undefined)
  }
  if (running) {
    again = true
    return
  }
  schedule(urgent ? 0 : 1500)
}

const wake = () => {
  if (document.visibilityState !== 'visible') return
  lastReferenceAt = 0
  void syncNow()
}

/** Starts keeping this device in step for the signed-in person. */
export function startSync(employee: Employee) {
  if (isDemo) return
  me = employee
  // The accountants open the seals first: read them right away, in parallel with everything else.
  if (usesSeals(employee)) void import('../features/seals/repo').then((m) => m.refreshSeals())
  window.addEventListener('online', wake)
  document.addEventListener('visibilitychange', wake)
  void syncNow()
}

export function stopSync() {
  me = null
  lastReferenceAt = 0
  window.clearTimeout(timer)
  window.removeEventListener('online', wake)
  document.removeEventListener('visibilitychange', wake)
  setState({ phase: 'idle', problem: null, refused: [] })
}


/** A sheet may name a generator or zone added on another device since the lists were read. */
async function listsMissing(): Promise<boolean> {
  const [gens, zones, reports, sheets] = await Promise.all([db.generators.toArray(), db.zones.toArray(), db.siteReports.toArray(), db.distributionSheets.toArray()])
  const g = new Set(gens.map((x) => x.id))
  const z = new Set(zones.map((x) => x.id))
  return reports.some((r) => r.generators.some((l) => !g.has(l.generatorId))) || sheets.some((s) => s.zones.some((e) => !z.has(e.zoneId)))
}

// ---------- Live view: a sheet being filled right now ----------
let liveUsers = 0
let liveTimer: number | undefined
let liveBusy = false
let liveChannel: { unsubscribe(): unknown } | null = null

/** Brings back only the sheets (no lists), quickly; used while the manager watches today. */
async function pullLive() {
  if (!me || liveBusy || running || document.visibilityState !== 'visible' || !navigator.onLine) return
  liveBusy = true
  try {
    for (const spec of KINDS) if (canRead(spec, me)) await pullSheets(spec)
    if (await listsMissing()) await pullReference()
  } catch {
    // The usual round tries again.
  } finally {
    liveBusy = false
  }
}

function startLive() {
  liveTimer = window.setInterval(() => void pullLive(), LIVE_EVERY_MS)
  const sb = getSupabase()
  if (!sb) return
  // Instant when the project has Realtime on for these tables (update-6.sql); the timer covers the rest.
  try {
    const ch = sb.channel('m2-live-sheets')
    for (const spec of KINDS) ch.on('postgres_changes', { event: '*', schema: 'public', table: spec.header }, () => void pullLive())
    ch.subscribe()
    liveChannel = ch
  } catch {
    liveChannel = null
  }
}

function stopLive() {
  window.clearInterval(liveTimer)
  liveTimer = undefined
  if (liveChannel) {
    const sb = getSupabase()
    void (sb ? sb.removeChannel(liveChannel as never) : liveChannel.unsubscribe())
    liveChannel = null
  }
}

/** While a screen showing a day still being filled is open, keeps it up to date within seconds. */
export function useLiveSheets(active: boolean) {
  useEffect(() => {
    if (!active || isDemo) return
    if (liveUsers++ === 0) startLive()
    void pullLive()
    return () => {
      if (--liveUsers === 0) stopLive()
    }
  }, [active])
}

type Parked = Partial<Record<SheetKind, SheetDoc[]>>
const parkedKey = (employeeId: string) => `parked:${employeeId}`

/**
 * Before the first screen after signing in. If someone else used this device before, their sheets
 * are cleared from the screens, but anything of theirs not on the server yet is put aside for them
 * (never deleted) and goes back in when they sign in here again. Background sync starts separately.
 */
export async function prepareDevice(employee: Employee): Promise<void> {
  if (isDemo) return
  const previous = await getMeta<string>('device-user')
  if (previous !== employee.id) {
    await db.transaction('rw', [db.siteReports, db.distributionSheets, db.outbox, db.meta], async () => {
      if (previous) {
        const parked = (await getMeta<Parked>(parkedKey(previous))) ?? {}
        let any = false
        for (const spec of KINDS) {
          const unsent = await spec.table.filter(hasUnsent).toArray()
          if (!unsent.length) continue
          any = true
          // One copy per day: the newer one wins.
          const byDay = new Map((parked[spec.kind] ?? []).map((d) => [spec.dateOf(d), d]))
          for (const d of unsent) {
            const old = byDay.get(spec.dateOf(d))
            if (!old || old.updatedAt <= d.updatedAt) byDay.set(spec.dateOf(d), d)
          }
          parked[spec.kind] = [...byDay.values()]
        }
        if (any) await setMeta(parkedKey(previous), parked)
      }
      await db.siteReports.clear()
      await db.distributionSheets.clear()
      await db.outbox.clear()
      for (const spec of KINDS) await deleteMeta(`pull:${spec.kind}`)
      // This person's own unsent work from an earlier visit: back in, to be sent now.
      const mine = await getMeta<Parked>(parkedKey(employee.id))
      if (mine) {
        for (const spec of KINDS) if (mine[spec.kind]?.length) await spec.table.bulkPut(mine[spec.kind]!)
        await deleteMeta(parkedKey(employee.id))
      }
      await setMeta('device-user', employee.id)
    })
  }
}

/** Before signing out: one last try to send what is waiting (a few seconds at most). */
export async function flushBeforeSignOut(waitMs = 8_000): Promise<void> {
  if (isDemo || !me || !navigator.onLine) return
  await Promise.race([syncNow(), new Promise((r) => setTimeout(r, waitMs))])
}
