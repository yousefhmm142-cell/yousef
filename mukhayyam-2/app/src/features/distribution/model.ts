import { mergeDocs } from '../sheets/merge'
import type { ISODate } from '../../lib/dates'
import { sum } from '../../lib/numbers'
import { BANDS, bandsInSpan, emptyBandReadings, padBands, emptyLoads, hasBandReadings, loadsComplete, phaseImbalancePct, readingsAverage, type BandReadings, type LoadUnit, type Loads } from '../sheets/loads'
import { blankMeta, newId, type SheetMeta } from '../sheets/workflow'

// The device keeps one day's sheet as a single document; the server stores it in
// distribution_sheets, zone_day_entries (hours per zone) and zone_runs (supabase/migrations).
// Every figure is typed by the distribution supervisor, as on the paper form.

export interface Zone {
  id: number
  name: string
  isActive: boolean
  sortOrder: number
}

export interface ZoneRun {
  id: string
  runNo: number
  /** "HH:MM"; an end earlier than the start means the run went past midnight. */
  start: string
  end: string
  loadUnit: LoadUnit
  loads: Loads
  /** Readings added beyond L1–L3 (as many as needed); they count in the average. */
  extra: Array<number | null>
}

export interface ZoneEntry {
  id: string
  zoneId: number
  /** False when the zone got no power that day; its hours and runs are then not asked for. */
  supplied: boolean
  supplyHours: number | null
  runs: ZoneRun[]
  /** The paper's loads table: three readings in every hour band (9 · 12 · 3 · 6 · 9 · 12). */
  bands: BandReadings
}

export interface DistributionSheet extends SheetMeta {
  sheetDate: ISODate
  zones: ZoneEntry[]
  notes: string
}

export const MAX_ZONE_RUNS = 6
export const RUN_NAMES = ['الأولى', 'الثانية', 'الثالثة', 'الرابعة', 'الخامسة', 'السادسة'] as const

export function emptyZoneRun(runNo: number, loadUnit: LoadUnit = 'A'): ZoneRun {
  return { id: newId(), runNo, start: '', end: '', loadUnit, loads: emptyLoads(), extra: [] }
}

function emptyEntry(zone: Zone, previous: DistributionSheet | null): ZoneEntry {
  const unit = previous?.zones.find((z) => z.zoneId === zone.id)?.runs[0]?.loadUnit ?? 'A'
  return { id: newId(), zoneId: zone.id, supplied: true, supplyHours: null, runs: [emptyZoneRun(1, unit)], bands: emptyBandReadings() }
}

/** A blank sheet with every active zone listed. Only the load unit carries over, never figures. */
export function newSheet(sheetDate: ISODate, zones: Zone[], createdBy: string, previous: DistributionSheet | null, now: string): DistributionSheet {
  return {
    ...blankMeta(createdBy, now),
    id: newId(),
    sheetDate,
    zones: zones.filter((z) => z.isActive).map((z) => emptyEntry(z, previous)),
    notes: '',
  }
}

/** Adds zones made active after this draft was started; nothing typed is removed. */
export function reconcileSheet(sheet: DistributionSheet, zones: Zone[]): DistributionSheet {
  const missing = zones.filter((z) => z.isActive && !sheet.zones.some((e) => e.zoneId === z.id))
  // A draft started before the hourly table existed gets an empty one.
  // …and one saved with the older six periods gets the seventh (12–3 after midnight) empty.
  const old = sheet.zones.some((e) => !e.bands || e.bands.length < BANDS.length)
  if (!missing.length && !old) return sheet
  const kept = old ? sheet.zones.map((e) => ({ ...e, bands: padBands(e.bands) })) : sheet.zones
  return { ...sheet, zones: [...kept, ...missing.map((z) => emptyEntry(z, null))] }
}

export function sheetTotals(sheet: DistributionSheet) {
  const supplied = sheet.zones.filter((z) => z.supplied)
  return {
    totalHours: sum(supplied.map((z) => z.supplyHours)),
    suppliedZones: supplied.length,
    runs: supplied.reduce((n, z) => n + z.runs.filter((r) => r.start || r.end).length, 0),
  }
}

/** Hours of supply from the run times (a run past midnight counts to the end), to two decimals; null until a run is complete. */
export function hoursFromZoneRuns(runs: Array<Pick<ZoneRun, 'start' | 'end'>>): number | null {
  const parts = runs.filter((r) => r.start && r.end && r.start !== r.end).map((r) => (minutes(r.end) - minutes(r.start) + 1440) % 1440)
  if (!parts.length) return null
  return Math.round((parts.reduce((a, b) => a + b, 0) / 60) * 100) / 100
}

/** The sheet here with what others wrote into it since «base», and the hours worked out again. */
export const mergeSheet = (base: object | undefined, mine: DistributionSheet, theirs: DistributionSheet): DistributionSheet =>
  applyAutoHours(structuredClone(mergeDocs(base, mine, theirs)))

/** The hours of every zone come from its run times: nobody types them. */
export function applyAutoHours(sheet: DistributionSheet): DistributionSheet {
  for (const z of sheet.zones) z.supplyHours = z.supplied ? hoursFromZoneRuns(z.runs) : null
  return sheet
}

/** What is still empty in one zone, in plain words. */
export function missingInZone(entry: ZoneEntry): string[] {
  if (!entry.supplied) return []
  const out: string[] = []
  entry.runs.forEach((r, i) => {
    if (!r.start || !r.end) out.push(`وقت التشغيلة ${RUN_NAMES[i]}`)
  })
  // The loads are the hourly table (an empty hour is a dash); only a table with nothing in it is flagged.
  const anyLoad = hasBandReadings(entry.bands) || entry.runs.some((r) => r.loads.some((l) => l !== null))
  if (!anyLoad) out.push('الأحمال حسب الساعة')
  return out
}

export const crossesMidnight = (run: Pick<ZoneRun, 'start' | 'end'>) => !!run.start && !!run.end && run.end < run.start

const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number)
  return (h ?? 0) * 60 + (m ?? 0)
}

/** Where a run sits on a 24-hour bar, in minutes from midnight; a run past midnight becomes two pieces. */
export function runSegments(run: Pick<ZoneRun, 'start' | 'end'>): Array<[number, number]> {
  if (!run.start || !run.end) return []
  const a = minutes(run.start)
  const b = minutes(run.end)
  if (a === b) return []
  return b > a ? [[a, b]] : [[a, 24 * 60], [0, b]]
}

/** What a run carried: the hour bands it overlaps (a table filled by hour), or its own readings (a sheet from before). */
export interface RunLoad {
  /** One figure per band touched (the mean of its three readings): the points of the wave. */
  samples: number[]
  avg: number | null
  /** The widest gap between the strongest and weakest phase, as a percentage, in any band touched. */
  gapPct: number | null
}

export function runLoad(entry: ZoneEntry, run: Pick<ZoneRun, 'start' | 'end' | 'loads' | 'extra'>): RunLoad {
  if (hasBandReadings(entry.bands)) {
    const ids = [...new Set(runSegments(run).flatMap(([a, b]) => bandsInSpan(a, b)))].sort((x, y) => x - y)
    const full = ids.map((i) => entry.bands[i]!).filter((l): l is [number, number, number] => !!l && loadsComplete(l))
    const samples = full.map((l) => (l[0] + l[1] + l[2]) / 3)
    const gaps = full.map(phaseImbalancePct).filter((g): g is number => g !== null)
    return {
      samples,
      avg: samples.length ? Math.round((samples.reduce((a, b) => a + b, 0) / samples.length) * 10) / 10 : null,
      gapPct: gaps.length ? Math.max(...gaps) : null,
    }
  }
  const first = loadsComplete(run.loads) ? (run.loads[0] + run.loads[1] + run.loads[2]) / 3 : null
  return {
    samples: first === null ? [] : [first, ...(run.extra ?? []).filter((x): x is number => x !== null)],
    avg: readingsAverage(run.loads, run.extra),
    gapPct: phaseImbalancePct(run.loads),
  }
}
