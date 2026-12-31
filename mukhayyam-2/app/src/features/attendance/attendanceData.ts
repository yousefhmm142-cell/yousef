import { useMemo } from 'react'
import { useTeam } from '../../data/team'
import { todayISO,type ISODate } from '../../lib/dates'
import { useNow } from '../../lib/useNow'
import type { Employee } from '../../types'
import { type Tone } from '../../ui/primitives'
import { SheetStateError } from '../sheets/workflow'
import {
useHolidays,
useLeaves,usePunches,
useSchedules
} from './repo'
import {
dayResult,
gazaDate,
gazaTime,groupOf,toMinutes,type DayResult,type SheetGroup,
type DayStatus,type Leave,type Punch,type Schedule
} from './rules'

export const statusTone: Record<DayStatus, Tone> = {
  present: 'ok',
  late: 'ok',
  working: 'ok',
  no_out: 'warn',
  pending: 'neutral',
  absent: 'danger',
  off: 'neutral',
  holiday: 'neutral',
  leave: 'info',
  future: 'neutral',
}

export const errText = (e: unknown) =>
  ({ offline: 'يحتاج إنترنت. اتصل وحاول مرة أخرى.', reason_needed: 'اكتب السبب.' } as Record<string, string>)[e instanceof SheetStateError ? e.message : ''] ??
  'تعذّر الحفظ. حاول مرة أخرى.'

/** Rows older than the device keeps, fetched for one period (see RangeSheet). */
export interface OlderRows {
  punches: Punch[]
  leaves: Leave[]
  /** The very first scan the system has. */
  firstScan: string | null
}

const merge = <T extends { id: string }>(local: T[], older: T[]) => {
  const have = new Set(local.map((r) => r.id))
  return [...older.filter((r) => !have.has(r.id)), ...local]
}

/** Everything needed to work out any person's day. */
export function useAttendanceData(older?: OlderRows | null) {
  const team = useTeam()
  const schedules = useSchedules()
  const localPunches = usePunches()
  const localLeaves = useLeaves()
  const punches = useMemo(() => (localPunches && older ? merge(localPunches, older.punches) : localPunches), [localPunches, older])
  const leaves = useMemo(() => (localLeaves && older ? merge(localLeaves, older.leaves) : localLeaves), [localLeaves, older])
  const holidays = useHolidays()
  const now = useNow(60_000)
  const today = todayISO()
  const nowMin = toMinutes(gazaTime(now.toISOString()))
  // The team's own order, with those on the «بطالة» hours at the end of the list (and of the printed sheet).
  const people = useMemo(() => {
    const idle = (e: Employee) => (schedules?.find((s) => s.id === e.scheduleId)?.name ?? '').includes('بطالة')
    const list = (team ?? []).filter((e) => e.tracksAttendance)
    return [...list.filter((e) => !idle(e)), ...list.filter(idle)]
  }, [team, schedules])
  const byDay = useMemo(() => {
    const m = new Map<string, typeof punches>()
    for (const p of punches ?? []) {
      const k = `${p.employeeId}|${gazaDate(p.at)}`
      m.set(k, [...(m.get(k) ?? []), p])
    }
    return m
  }, [punches])
  const ready = !!team && !!schedules && !!punches && !!leaves && !!holidays
  // Absences count from the first scan the system ever saw, not from before it was in use.
  const trackingFrom = useMemo(() => {
    const first = older?.firstScan ? gazaDate(older.firstScan) : today
    return (punches ?? []).reduce<ISODate>((min, p) => (gazaDate(p.at) < min ? gazaDate(p.at) : min), first < today ? first : today)
  }, [punches, older, today])
  const scheduleOf = (e: Employee): Schedule | undefined => schedules?.find((s) => s.id === e.scheduleId) ?? schedules?.[0]
  const day = (e: Employee, date: ISODate): DayResult | null => {
    const s = scheduleOf(e)
    if (!s) return null
    return dayResult({
      date,
      today,
      nowMin,
      punches: byDay.get(`${e.id}|${date}`) ?? [],
      schedule: s,
      holiday: holidays?.find((h) => h.date === date)?.name,
      leave: leaves?.find((l) => l.employeeId === e.id && l.from <= date && l.to >= date),
      trackingFrom,
    })
  }
  return { ready, people, day, scheduleOf, today, byDay }
}

export type Data = ReturnType<typeof useAttendanceData>

/** Who is on one of the three sheets; the site's manager heads theirs. */
export function sheetPeople(data: Data, group: SheetGroup): Employee[] {
  const list = data.people.filter((e) => groupOf(data.scheduleOf(e)?.name) === group)
  const boss = (e: Employee) => !!e.jobTitle?.includes('مدير')
  return group === 'site' ? [...list.filter(boss), ...list.filter((e) => !boss(e))] : list
}
