import { addDays, isISODate, type ISODate } from '../../lib/dates'
import { weekStart } from './rules'

/** The longest period one sheet takes (a year). */
export const MAX_RANGE_DAYS = 366

/** Every day from one date to the other (either order), or nothing when they are not dates or too far apart. */
export function rangeDays(a: string, b: string): ISODate[] {
  if (!isISODate(a) || !isISODate(b)) return []
  const [from, to] = a <= b ? [a, b] : [b, a]
  const count = Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000) + 1
  return count > MAX_RANGE_DAYS ? [] : Array.from({ length: count }, (_, i) => addDays(from, i))
}

/** The period cut into work weeks (Saturday first), so it prints like the weekly sheet. */
export function weeksOf(days: ISODate[]): ISODate[][] {
  const weeks = new Map<ISODate, ISODate[]>()
  for (const d of days) weeks.set(weekStart(d), [...(weeks.get(weekStart(d)) ?? []), d])
  return [...weeks.values()]
}
