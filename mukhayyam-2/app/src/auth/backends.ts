import type { SupabaseClient } from '@supabase/supabase-js'
import { AUTH_STORAGE_KEY } from '../data/supabase'
import { config } from '../config'
import { db, deleteMeta, getMeta, setMeta } from '../data/db'
import { ensureDemoData } from '../data/demo'
import { syncClock } from '../lib/clock'
import type { Employee, Role } from '../types'

export interface AuthBackend {
  /** The person already signed in on this device, if any. Works offline. */
  restore(): Promise<Employee | null>
  signIn(phone: string, pin: string): Promise<Employee>
  signOut(): Promise<void>
}

export type AuthErrorCode = 'rate_limited' | 'bad_credentials' | 'offline' | 'inactive' | 'unknown'

export class AuthError extends Error {
  readonly code: AuthErrorCode
  constructor(code: AuthErrorCode) {
    super(code)
    this.code = code
  }
}

export const authErrorText: Record<AuthErrorCode, { title: string; detail: string }> = {
  rate_limited: { title: 'محاولات كثيرة', detail: 'استنى ربع ساعة وحاول من جديد.' },
  bad_credentials: { title: 'رقم الجوال أو الرمز غير صحيح', detail: 'تأكد منهما وحاول مرة أخرى.' },
  offline: { title: 'لا يوجد اتصال بالإنترنت', detail: 'أول دخول على هذا الجهاز يحتاج إنترنت، وبعدها يعمل التطبيق بدونه.' },
  inactive: { title: 'هذا الحساب غير مفعّل', detail: 'تواصل مع مسؤول النظام لتفعيله.' },
  unknown: { title: 'تعذّر الدخول الآن', detail: 'حاول مرة أخرى بعد قليل.' },
}

// ---------- Demo mode: sample accounts stored on this device ----------
const DEMO_SESSION = 'demo-session'

export const demoBackend: AuthBackend = {
  async restore() {
    await ensureDemoData()
    const id = await getMeta<string>(DEMO_SESSION)
    const employee = id ? await db.employees.get(id) : undefined
    return employee?.isActive ? employee : null
  },
  async signIn(phone, pin) {
    await ensureDemoData()
    const account = await db.demoAccounts.get(phone)
    if (!account || account.pin !== pin) throw new AuthError('bad_credentials')
    const employee = await db.employees.get(account.employeeId)
    if (!employee?.isActive) throw new AuthError('inactive')
    await setMeta(DEMO_SESSION, employee.id)
    return employee
  },
  async signOut() {
    await deleteMeta(DEMO_SESSION)
  },
}

// ---------- Real mode: Supabase ----------
const PROFILE = 'profile'

interface EmployeeRow {
  id: string
  full_name: string
  phone: string | null
  role: Role
  is_active: boolean
  tracks_attendance: boolean
  /** Only once update 10 is on the database. */
  can_seals?: boolean
  pages?: string[] | null
}

const toEmployee = (row: EmployeeRow): Employee => ({
  id: row.id,
  fullName: row.full_name,
  phone: row.phone,
  role: row.role,
  isActive: row.is_active,
  tracksAttendance: row.tracks_attendance,
  canSeals: row.can_seals ?? false,
  pages: row.pages ?? [],
})

async function loadProfile(sb: SupabaseClient, userId: string): Promise<Employee | null> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 5000)
  try {
    const { data, error } = await sb
      .from('employees')
      // '*' so sign-in keeps working on a database that does not have the newer columns yet.
      .select('*')
      .eq('auth_user_id', userId)
      .abortSignal(controller.signal).maybeSingle<EmployeeRow>()
    if (error) throw error
    return data ? toEmployee(data) : null
  } finally { window.clearTimeout(timer) }
}

function syncServerClock(sb: SupabaseClient) {
  syncClock(async () => {
    const { data, error } = await sb.rpc('server_now')
    if (error) throw error
    return new Date(data as string)
  }).catch(() => {
    // Offline or slow: keep the last measured offset.
  })
}

/** A slow line counts as no line: the app opens from what it already has. */
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try { return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), ms) })]) }
  finally { clearTimeout(timer) }
}

function storedUserId(): string | null {
  try {
    const session = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) ?? 'null')
    return typeof session?.user?.id === 'string' && typeof session?.refresh_token === 'string' ? session.user.id : null
  } catch { return null }
}

type SavedProfile = Employee & { authUserId?: string }

export function supabaseBackend(sb: SupabaseClient): AuthBackend {
  return {
    async restore() {
      const saved = await getMeta<SavedProfile>(PROFILE)
      const cachedFor = (userId: string | null) =>
        saved?.isActive && userId && (!saved.authUserId || saved.authUserId === userId) ? saved : null
      if (!navigator.onLine) return cachedFor(storedUserId())
      let userId: string | null
      try {
        const { data, error } = await withTimeout(sb.auth.getSession(), 2200)
        if (error) throw error
        userId = data.session?.user.id ?? null
      } catch { return cachedFor(storedUserId()) }
      if (!userId) return null
      let employee: Employee | null
      try { employee = await loadProfile(sb, userId) }
      catch { return cachedFor(userId) }
      if (!employee?.isActive) {
        await deleteMeta(PROFILE)
        void sb.auth.signOut({ scope: 'local' }).catch(() => undefined)
        return null
      }
      await setMeta(PROFILE, { ...employee, authUserId: userId })
      syncServerClock(sb)
      return employee
    },
    async signIn(phone, pin) {
      if (!navigator.onLine) throw new AuthError('offline')
      const { data, error } = await sb.auth.signInWithPassword({
        email: `${phone}@${config.authEmailDomain}`,
        password: pin,
      })
      if (error) {
        if (error.status === 429 || error.message.includes('محاولات كثيرة')) throw new AuthError('rate_limited')
        if (error.status === 400 && error.code === 'invalid_credentials') throw new AuthError('bad_credentials')
        throw new AuthError(navigator.onLine ? 'unknown' : 'offline')
      }
      const previous = await getMeta<SavedProfile>(PROFILE)
      if (previous?.authUserId !== data.user.id) await deleteMeta(PROFILE)
      const employee = await loadProfile(sb, data.user.id).catch(() => { throw new AuthError(navigator.onLine ? 'unknown' : 'offline') })
      if (!employee?.isActive) {
        await deleteMeta(PROFILE)
        void sb.auth.signOut({ scope: 'local' }).catch(() => undefined)
        throw new AuthError('inactive')
      }
      await setMeta(PROFILE, { ...employee, authUserId: data.user.id })
      syncServerClock(sb)
      return employee
    },
    async signOut() {
      await sb.auth.signOut().catch(() => undefined)
      await deleteMeta(PROFILE)
    },
  }
}
