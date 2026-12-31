import { addDays, isISODate, type ISODate } from '../../lib/dates'
import type { DayStatus } from './rules'

/** The longest period one sheet takes (a year). */
export const MAX_RANGE_DAYS = 366

/** Every day from one date to the other (either order), or nothing when they are not dates or too far apart. */
export function rangeDays(a: string, b: string): ISODate[] {
  if (!isISODate(a) || !isISODate(b)) return []
  const [from, to] = a <= b ? [a, b] : [b, a]
  const count = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1
  return count > MAX_RANGE_DAYS ? [] : Array.from({ length: count }, (_, i) => addDays(from, i))
}

export function chunk<T>(list: T[], size: number): T[][] {
  return Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))
}

/** One letter per day on the printed period sheet. */
export const dayMark: Record<DayStatus, string> = {
  present: 'ح',
  late: 'ح',
  working: 'ح',
  no_out: 'ح',
  absent: 'غ',
  leave: 'إ',
  holiday: 'ع',
  off: '–',
  pending: '',
  future: '',
}
