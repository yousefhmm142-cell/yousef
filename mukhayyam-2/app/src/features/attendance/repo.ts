import type { EntityTable } from 'dexie'
import { useLiveQuery } from 'dexie-react-hooks'
import { isDemo } from '../../config'
import { ensureDemoData } from '../../data/demo'
import { db, getMeta, setMeta, type AttendanceDevice, type AttendancePoint } from '../../data/db'
import { getSupabase } from '../../data/supabase'
import { flushActions, getActions, onActionsSent, runOrQueue } from '../../data/actions'
import { allPages } from '../../data/pages'
import { serverNow } from '../../lib/clock'
import { addDays, todayISO, type ISODate } from '../../lib/dates'
import { SheetStateError } from '../sheets/workflow'
import { leaveFromRow, punchFromRow, type LeaveRow, type PunchRow } from './remote'
import { gazaDate, gazaTime, gazaToIso, type LeaveType, type Punch, type PunchKind } from './rules'

// Attendance lives on the server; the manager's devices keep the last 60 days for reading (also
// offline). The QR page (no sign-in) talks to the server directly. Demo mode keeps everything here.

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

// ---------- Reading (manager) ----------
export const useSchedules = () => useLiveQuery(() => db.schedules.toArray(), [])
export const usePunches = () => useLiveQuery(() => db.punches.toArray(), [])
export const useLeaves = () => useLiveQuery(() => db.leaves.toArray(), [])
export const useHolidays = () => useLiveQuery(() => db.holidays.toArray(), [])
export const usePoints = () => useLiveQuery(() => db.attendancePoints.toArray(), [])
export const useDevices = () => useLiveQuery(() => db.attendanceDevices.toArray(), [])

/** Rows written here without internet and not sent yet: kept on screen until they are. */
let waiting = new Set<string>()
async function replace<T extends { id: string | number }>(table: EntityTable<T, 'id'>, rows: T[]) {
  const keep = new Set<string | number>([...rows.map((r) => r.id), ...waiting])
  rows = rows.filter((r) => !waiting.has(String(r.id)))
  const old = await table.toArray()
  await table.bulkDelete(old.filter((o) => !keep.has(o.id)).map((o) => o.id) as Parameters<typeof table.bulkDelete>[0])
  await table.bulkPut(rows)
}

/** How far back the device keeps punches and leaves. */
export const CACHE_DAYS = 120

/** Brings the last 120 days of punches, leaves, holidays, the QR sheet and the phones. */
export async function refreshAttendance(): Promise<void> {
  if (isDemo) return
  await flushActions()
  waiting = new Set((await getActions()).filter((a) => a.table === 'attendance_punches' || a.table === 'leaves').map((a) => String(a.row?.id ?? a.rowId)))
  const sb = getSupabase()
  if (!sb || !navigator.onLine) return
  const since = new Date(Date.now() - CACHE_DAYS * 86_400_000).toISOString()
  const [punches, leaves, holidays, points, devices] = await Promise.all([
    // Page after page: one request stops at 1000 rows, and this list is oldest first, so this week's scans fell off.
    allPages<PunchRow>((from, to) => sb.from('attendance_punches').select('id, employee_id, kind, at, method, reason, recorded_by').gte('at', since).order('at').order('id').range(from, to)),
    sb.from('leaves').select('id, employee_id, from_date, to_date, type, notes').gte('to_date', since.slice(0, 10)),
    sb.from('holidays').select('holiday_date, name'),
    sb.from('attendance_points').select('id, name, code, is_active, revoked_at, lat, lng, radius_m, allowed_ips, network_required, free_punch'),
    sb.from('attendance_devices').select('id, employee_id, label, created_at, last_used_at, revoked_at'),
  ])
  if (!punches || leaves.error || holidays.error || points.error || devices.error) return
  await db.transaction('rw', [db.punches, db.leaves, db.holidays, db.attendancePoints, db.attendanceDevices], async () => {
    await replace(db.punches, punches.map(punchFromRow))
    await replace(db.leaves, (leaves.data as LeaveRow[]).map(leaveFromRow))
    await db.holidays.clear()
    await db.holidays.bulkPut((holidays.data as Array<{ holiday_date: string; name: string }>).map((h) => ({ date: h.holiday_date, name: h.name })))
    await replace<AttendancePoint>(
      db.attendancePoints,
      (points.data as Array<{ id: number; name: string; code: string; is_active: boolean; revoked_at: string | null; lat: number | null; lng: number | null; radius_m: number; network_required: boolean; free_punch: boolean; allowed_ips: string[] | null }>).map((p) => ({
        id: p.id,
        name: p.name,
        code: p.code,
        isActive: p.is_active && !p.revoked_at,
        lat: p.lat,
        lng: p.lng,
        radiusM: p.radius_m,
        allowedIps: p.allowed_ips ?? [],
        networkRequired: p.network_required, freePunch: p.free_punch,
      })),
    )
    await replace<AttendanceDevice>(
      db.attendanceDevices,
      (devices.data as Array<{ id: string; employee_id: string; label: string | null; created_at: string; last_used_at: string | null; revoked_at: string | null }>).map((d) => ({
        id: d.id,
        employeeId: d.employee_id,
        label: d.label ?? '',
        createdAt: d.created_at,
        lastUsedAt: d.last_used_at,
        revokedAt: d.revoked_at,
      })),
    )
  })
}

/** An older period, read from the server for one sheet and not kept on the device. */
export async function fetchAttendanceRange(from: ISODate, to: ISODate) {
  const sb = online()
  const [punches, leaves, first] = await Promise.all([
    allPages<PunchRow>((a, b) => sb.from('attendance_punches').select('id, employee_id, kind, at, method, reason, recorded_by').gte('at', gazaToIso(from, '00:00')).lt('at', gazaToIso(addDays(to, 2), '00:00')).order('at').order('id').range(a, b)),
    allPages<LeaveRow>((a, b) => sb.from('leaves').select('id, employee_id, from_date, to_date, type, notes').lte('from_date', to).gte('to_date', from).order('id').range(a, b)),
    sb.from('attendance_punches').select('at').order('at').limit(1),
  ])
  if (!punches || !leaves || first.error) throw new SheetStateError('unknown')
  return { punches: punches.map(punchFromRow), leaves: leaves.map(leaveFromRow), firstScan: (first.data as Array<{ at: string }>)[0]?.at ?? null }
}

// ---------- Manager's corrections ----------
/** A punch the person forgot to scan, with the reason; kept as "manual" in the stored record. */
export async function addManualPunch(employeeId: string, date: ISODate, time: string, kind: PunchKind, reason: string, by: string) {
  // The reason is optional for the manager; the record still says it was entered by hand.
  const text = reason.trim() || 'سجّله المدير'
  const at = gazaToIso(date, time)
  if (isDemo) {
    await db.punches.put({ id: crypto.randomUUID(), employeeId, kind, at, method: 'manual', reason: text, recordedBy: by })
    return
  }
  const id = crypto.randomUUID()
  await act({ table: 'attendance_punches', op: 'insert', row: { id, employee_id: employeeId, kind, at, method: 'manual', reason: text, recorded_by: by }, label: 'تسجيل يدوي' },
    () => db.punches.put({ id, employeeId, kind, at, method: 'manual', reason: text, recordedBy: by }))
}

/** Sends now, or keeps it on this device until the internet is back (see data/actions). */
async function act(a: Parameters<typeof runOrQueue>[0], local: () => Promise<unknown>) {
  try {
    if ((await runOrQueue(a, async () => { await local() })) === 'sent') { await local(); void refreshAttendance() }
  } catch {
    throw new SheetStateError('not_allowed')
  }
}

/**
 * Changes the time of a punch (scanned or manual). It is then marked manual, with the old time in
 * the reason, so it is clear on every sheet that the manager corrected it.
 */
export async function updatePunchTime(punch: Punch, date: ISODate, time: string, by: string) {
  const at = gazaToIso(date, time)
  if (at === punch.at) return
  const was = gazaTime(punch.at)
  const reason = punch.method === 'manual' && punch.reason ? punch.reason.replace(/ · عُدّل من \d\d:\d\d$/, '') + ` · عُدّل من ${was}` : `عُدّل من ${was}`
  if (isDemo) {
    await db.punches.put({ ...punch, at, method: 'manual', reason, recordedBy: by })
    return
  }
  await act({ table: 'attendance_punches', op: 'update', rowId: punch.id, row: { at, method: 'manual', reason, recorded_by: by }, label: 'تعديل وقت' },
    () => db.punches.put({ ...punch, at, method: 'manual', reason, recordedBy: by }))
}

export async function deletePunch(id: string) {
  if (isDemo) return void (await db.punches.delete(id))
  await act({ table: 'attendance_punches', op: 'delete', rowId: id, label: 'حذف تسجيل' }, () => db.punches.delete(id))
}

export async function addLeave(employeeId: string, date: ISODate, type: LeaveType, by: string, notes = '', days = 1) {
  const why = notes.trim()
  const to = addDays(date, Math.max(1, days) - 1)
  if (isDemo) {
    await db.leaves.put({ id: crypto.randomUUID(), employeeId, from: date, to, type, notes: why })
    return
  }
  const id = crypto.randomUUID()
  await act({ table: 'leaves', op: 'insert', row: { id, employee_id: employeeId, from_date: date, to_date: to, type, approved_by: by, notes: why || null }, label: 'إجازة' },
    () => db.leaves.put({ id, employeeId, from: date, to, type, notes: why }))
}

export async function deleteLeave(id: string) {
  if (isDemo) return void (await db.leaves.delete(id))
  await act({ table: 'leaves', op: 'delete', rowId: id, label: 'إلغاء إجازة' }, () => db.leaves.delete(id))
}

onActionsSent(refreshAttendance)

const newPointCode = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')

/** A new code for the printed sheet: the old paper stops working at once. */
export async function renewPoint(point: AttendancePoint) {
  const code = newPointCode()
  if (isDemo) return void (await db.attendancePoints.update(point.id, { code }))
  const sb = online()
  const res = await sb.from('attendance_points').update({ code, revoked_at: null, is_active: true }).eq('id', point.id)
  check(res.error, res.status)
  await refreshAttendance()
}

export async function revokeDevice(id: string) {
  const now = serverNow().toISOString()
  if (isDemo) return void (await db.attendanceDevices.update(id, { revokedAt: now }))
  const sb = online()
  const res = await sb.from('attendance_devices').update({ revoked_at: now }).eq('id', id)
  check(res.error, res.status)
  await refreshAttendance()
}

// ---------- Admin: hours and 4-digit code per person ----------
const DEMO_CODES = 'demo-attendance-codes'

export async function setAttendance(employeeId: string, scheduleId: number | null, code: string | null) {
  if (isDemo) {
    if (scheduleId !== null) await db.employees.update(employeeId, { scheduleId })
    if (code) await setMeta(DEMO_CODES, { ...((await getMeta<Record<string, string>>(DEMO_CODES)) ?? {}), [employeeId]: code })
    return
  }
  const sb = online()
  const { error, status } = await sb.rpc('admin_set_attendance', { p_employee_id: employeeId, p_schedule_id: scheduleId, p_code: code })
  check(error, status)
}

/** Who already has an attendance code (never the code itself). */
export async function codeHolders(): Promise<Set<string>> {
  if (isDemo) return new Set(Object.keys((await getMeta<Record<string, string>>(DEMO_CODES)) ?? {}))
  const sb = getSupabase()
  if (!sb || !navigator.onLine) return new Set()
  const { data } = await sb.rpc('attendance_code_holders')
  return new Set(((data as string[] | null) ?? []).map(String))
}

// ---------- The QR page (no sign-in) ----------
export interface ScanResult {
  name: string
  repeat: boolean
  /** recorded: just recorded · repeat: a second look within minutes · wait: too soon to leave · ready: can record now (peek) · full: two scans already today. */
  status?: 'recorded' | 'repeat' | 'wait' | 'ready' | 'full'
  next?: PunchKind
  wait_until?: string | null
  punches: Array<{ kind: PunchKind; at: string }>
}

export async function scanPeople(point: string): Promise<Array<{ id: string; name: string }>> {
  if (isDemo) {
    // A phone opening the sheet or the link for the first time: the sample data may still be loading.
    await ensureDemoData()
    if (!(await db.attendancePoints.filter((p) => p.code === point && p.isActive).first())) throw new SheetStateError('bad_point')
    return (await db.employees.toArray()).filter((e) => e.isActive && e.tracksAttendance).map((e) => ({ id: e.id, name: e.fullName })).sort((a, b) => a.name.localeCompare(b.name, 'ar'))
  }
  const sb = online()
  const { data, error, status } = await sb.rpc('attendance_people', { p_point: point })
  check(error, status)
  return data as Array<{ id: string; name: string }>
}

/** First scan on a phone: returns the phone's private key, or null for a wrong code. */
export async function scanRegister(point: string, employeeId: string, code: string): Promise<string | null> {
  const label = navigator.userAgent.match(/\(([^)]+)\)/)?.[1]?.slice(0, 120) ?? 'جوال'
  if (isDemo) {
    // A phone opening the sheet or the link for the first time: the sample data may still be loading.
    await ensureDemoData()
    const codes = (await getMeta<Record<string, string>>(DEMO_CODES)) ?? {}
    if (!codes[employeeId]) throw new SheetStateError('no_code')
    if (codes[employeeId] !== code) return null
    const token = crypto.randomUUID()
    await db.attendanceDevices.put({ id: crypto.randomUUID(), employeeId, label, createdAt: serverNow().toISOString(), lastUsedAt: null, revokedAt: null, tokenHash: token })
    return token
  }
  const sb = online()
  const { data, error, status } = await sb.rpc('attendance_register', { p_point: point, p_employee_id: employeeId, p_code: code, p_label: label })
  check(error, status)
  return (data as string | null) ?? null
}

export interface PhonePlace { lat: number; lng: number; acc: number }

/** Where this phone is now (asks the person's permission the first time). */
export function getPlace(): Promise<PhonePlace> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new SheetStateError('location_failed'))
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }),
      (e) => reject(new SheetStateError(e.code === 1 ? 'location_denied' : 'location_failed')),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 15_000 },
    )
  })
}

/** The manager, standing in the office, marks it as the place scans must come from. */
export async function setPointPlace(point: AttendancePoint, place: { lat: number; lng: number } | null, radiusM = 100) {
  if (isDemo) return void (await db.attendancePoints.update(point.id, { lat: place?.lat ?? null, lng: place?.lng ?? null, radiusM }))
  const sb = online()
  const res = await sb.from('attendance_points').update({ lat: place?.lat ?? null, lng: place?.lng ?? null, radius_m: radiusM }).eq('id', point.id)
  check(res.error, res.status)
  await refreshAttendance()
}

/** The manager, on the office internet, approves the address the server sees: scans must come from it. */
export async function addOfficeNetwork(point: AttendancePoint): Promise<{ ip: string; ips: string[] }> {
  if (isDemo) {
    const ips = [...(point.allowedIps ?? []), 'demo']
    await db.attendancePoints.update(point.id, { allowedIps: ips })
    return { ip: 'demo', ips }
  }
  const sb = online()
  const { data, error, status } = await sb.rpc('attendance_office_network_add', { p_point: point.id })
  check(error, status)
  await refreshAttendance()
  return data as { ip: string; ips: string[] }
}

/** Replaces the allowed addresses (remove one, or none = scans from anywhere again). */
export async function setOfficeNetworks(point: AttendancePoint, ips: string[]) {
  if (isDemo) return void (await db.attendancePoints.update(point.id, { allowedIps: ips }))
  const sb = online()
  const res = await sb.from('attendance_points').update({ allowed_ips: ips }).eq('id', point.id)
  check(res.error, res.status)
  await refreshAttendance()
}

/** People allowed to scan from anywhere (field staff). */
export async function loadPunchAnywhere(): Promise<Set<string>> {
  if (isDemo) return new Set()
  const sb = getSupabase()
  if (!sb || !navigator.onLine) return new Set()
  const { data } = await sb.from('employees').select('id').eq('punch_anywhere', true)
  return new Set(((data ?? []) as Array<{ id: string }>).map((r) => r.id))
}

export async function setPunchAnywhere(employeeId: string, value: boolean) {
  if (isDemo) return
  const sb = online()
  const { error, status } = await sb.rpc('admin_set_punch_anywhere', { p_id: employeeId, p_value: value })
  check(error, status)
}

export async function scanPunch(point: string, token: string, opts: { peek?: boolean; place?: PhonePlace } = {}): Promise<ScanResult> {
  if (isDemo) {
    // A phone opening the sheet or the link for the first time: the sample data may still be loading.
    await ensureDemoData()
    if (!(await db.attendancePoints.filter((p) => p.code === point && p.isActive).first())) throw new SheetStateError('bad_point')
    const device = await db.attendanceDevices.where('tokenHash').equals(token).first()
    if (!device || device.revokedAt) throw new SheetStateError('unknown_device')
    const who = await db.employees.get(device.employeeId)
    const today = todayISO()
    const mine = (await db.punches.where('employeeId').equals(device.employeeId).toArray()).filter((p) => gazaDate(p.at) === today).sort((a, b) => a.at.localeCompare(b.at))
    const last = mine[mine.length - 1]
    const now = serverNow()
    let repeat = false
    if (last && now.getTime() - Date.parse(last.at) < 120_000) repeat = true
    else {
      const punch: Punch = { id: crypto.randomUUID(), employeeId: device.employeeId, kind: last?.kind === 'in' ? 'out' : 'in', at: now.toISOString(), method: 'qr', reason: null, recordedBy: null }
      await db.punches.put(punch)
      mine.push(punch)
    }
    await db.attendanceDevices.update(device.id, { lastUsedAt: now.toISOString() })
    return { name: who?.fullName ?? '', repeat, punches: mine.map((p) => ({ kind: p.kind, at: p.at })) }
  }
  const sb = online()
  const { data, error, status } = await sb.rpc('attendance_punch', { p_point: point, p_token: token, p_lat: opts.place?.lat ?? null, p_lng: opts.place?.lng ?? null, p_acc: opts.place?.acc ?? null, p_peek: !!opts.peek })
  check(error, status)
  return data as ScanResult
}

/** Days shown in the weekly sheets: from 60 days back. */
export const firstKeptDay = () => addDays(todayISO(), -60)

export async function setAttendanceOptions(point: AttendancePoint,network: boolean,free: boolean) {
 const res=await online().rpc('attendance_options_set',{p_point:point.id,p_network:network,p_free:free});check(res.error,res.status);await refreshAttendance()
}
export async function fillAttendanceWeek(start:ISODate,employees:string[]) {
 const res=await online().rpc('attendance_fill_week',{p_start:start,p_employees:employees});check(res.error,res.status);await refreshAttendance();return res.data as number
}
export async function scanButtonPunch(point:string,token:string,kind:PunchKind) {
 let res=await online().rpc('attendance_button_punch',{p_point:point,p_token:token,p_kind:kind})
 if(res.error?.message==='need_location'){const place=await getPlace();res=await online().rpc('attendance_button_punch',{p_point:point,p_token:token,p_kind:kind,p_lat:place.lat,p_lng:place.lng,p_acc:place.acc})}
 check(res.error,res.status);return res.data as ScanResult
}
