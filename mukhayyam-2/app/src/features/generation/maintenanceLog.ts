import type { ISODate } from '../../lib/dates'
import { maintenanceLabel, type MaintenanceType, type SiteReport } from './model'

/** One maintenance job of one generator, as typed in a daily report. */
export interface MaintenanceRow {
  id: string
  date: ISODate
  generatorId: number
  types: MaintenanceType[]
  oilNewLiters: number | null
  oilUsedLiters: number | null
  description: string
  /** The generator's running hours since the job before this one (or since the first report on record). */
  hoursSincePrevious: number | null
  /** Days since the job before this one. */
  daysSincePrevious: number | null
  draft: boolean
}

const daysBetween = (a: ISODate, b: ISODate) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000)

/**
 * Every maintenance job on record, oldest first, with the running hours and days that passed since the previous
 * job of the same generator. A job typed with no generator is left out (nothing to file it under).
 */
export function maintenanceLog(reports: SiteReport[]): MaintenanceRow[] {
  const ordered = [...reports].sort((a, b) => a.reportDate.localeCompare(b.reportDate))
  const rows: MaintenanceRow[] = []
  const hours = new Map<number, number>()
  const last = new Map<number, ISODate>()
  for (const r of ordered) {
    for (const log of r.generators) if (log.didRun) hours.set(log.generatorId, (hours.get(log.generatorId) ?? 0) + (log.runHours ?? 0))
    for (const m of r.maintenance) {
      if (m.generatorId === null) continue
      const prev = last.get(m.generatorId)
      rows.push({
        id: m.id,
        date: r.reportDate,
        generatorId: m.generatorId,
        types: m.types,
        oilNewLiters: m.oilNewLiters,
        oilUsedLiters: m.oilUsedLiters,
        description: m.description.trim(),
        hoursSincePrevious: Math.round(hours.get(m.generatorId) ?? 0),
        daysSincePrevious: prev ? Math.max(0, daysBetween(prev, r.reportDate)) : null,
        draft: r.status === 'draft',
      })
      hours.set(m.generatorId, 0)
      last.set(m.generatorId, r.reportDate)
    }
  }
  return rows
}

export const typesText = (types: MaintenanceType[]) => (types.length ? types.map(maintenanceLabel).join('، ') : 'صيانة')
