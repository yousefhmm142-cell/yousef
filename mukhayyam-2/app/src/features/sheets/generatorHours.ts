import { GENERATION_BANDS, readBandValues } from './loads'

export const generatorHours = GENERATION_BANDS.map(({ from, to }) =>
  Array.from({ length: (to - from) / 60 }, (_, i) => from / 60 + i),
)

export const hourLabel = (hour: number) =>
  `${hour % 12 || 12} ${hour % 24 < 12 ? 'ص' : 'م'}`

export type GeneratorHourValues = Record<string, number | null>
export type GeneratorLoadValues = { band_loads: unknown; hourly_loads?: GeneratorHourValues }

export function readingMean(values: (number | null | undefined)[]): number | null {
  const recorded = values.filter((value): value is number => value != null)
  return recorded.length ? recorded.reduce((sum, value) => sum + value, 0) / recorded.length : null
}

export function applyGeneratorLoadChanges<T extends GeneratorLoadValues>(row: T, changes: GeneratorHourValues): T & { band_loads: (number | null)[]; hourly_loads: GeneratorHourValues } {
  const hours = { ...row.hourly_loads }
  const bands = readBandValues(row.band_loads)
  for (const [key, value] of Object.entries(changes)) {
    if (/^h([6-9]|1[0-9]|2[0-6])$/.test(key)) hours[key.slice(1)] = value
    else if (/^[0-6]$/.test(key) && !generatorHours[Number(key)]!.some(hour => String(hour) in hours)) bands[Number(key)] = value
  }
  generatorHours.forEach((period, index) => {
    if (period.some(hour => String(hour) in hours)) bands[index] = readingMean(period.map(hour => hours[hour]))
  })
  return { ...row, band_loads: bands, hourly_loads: hours }
}

export function generatorRecordedLoads(row: GeneratorLoadValues): (number | null)[] {
  const bands = readBandValues(row.band_loads)
  return generatorHours.flatMap((period, index) => period.some(hour => String(hour) in (row.hourly_loads ?? {}))
    ? period.map(hour => row.hourly_loads?.[hour] ?? null) : [bands[index] ?? null])
}
