import { describe, expect, it } from 'vitest'
import { rangeDays, weeksOf } from './range'

describe('attendance period', () => {
  it('lists every day of the period, whichever end is typed first', () => {
    const days = rangeDays('2026-12-30', '2027-01-02')
    expect(days).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
    expect(rangeDays('2027-01-02', '2026-12-30')).toEqual(days)
    expect(rangeDays('2026-12-30', '2026-12-30')).toEqual(['2026-12-30'])
  })
  it('refuses half-typed or far too long periods', () => {
    expect(rangeDays('', '2026-12-30')).toEqual([])
    expect(rangeDays('0002-12-01', '2026-12-30')).toEqual([])
    expect(rangeDays('2026-01-01', '2027-01-01')).toHaveLength(366)
    expect(rangeDays('2026-01-01', '2027-01-02')).toEqual([])
  })
  it('cuts the period into weeks starting Saturday', () => {
    // 31 December 2026 is a Thursday.
    expect(weeksOf(rangeDays('2026-12-31', '2027-01-03'))).toEqual([['2026-12-31', '2027-01-01'], ['2027-01-02', '2027-01-03']])
  })
})
