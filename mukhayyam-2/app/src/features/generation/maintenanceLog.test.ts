import { describe, expect, it } from 'vitest'
import { maintenanceLog } from './maintenanceLog'
import type { SiteReport } from './model'

const rep = (reportDate: string, runHours: number, ...jobs: Array<{ g: number | null; types: string[]; id: string }>) =>
  ({
    reportDate,
    status: 'approved',
    generators: [{ generatorId: 1, didRun: runHours > 0, runHours }],
    maintenance: jobs.map((j) => ({ id: j.id, generatorId: j.g, types: j.types, oilNewLiters: null, oilUsedLiters: null, description: ' تفصيل ' })),
  }) as unknown as SiteReport

describe('maintenance log', () => {
  it('lists every job oldest first with the hours and days since the previous one', () => {
    const rows = maintenanceLog([
      rep('2026-11-05', 12, { g: 1, types: ['oil_filter'], id: 'b' }),
      rep('2026-11-01', 10, { g: 1, types: ['oil_change'], id: 'a' }),
      rep('2026-11-03', 8),
    ])
    expect(rows.map((r) => r.id)).toEqual(['a', 'b'])
    expect(rows[0]!.hoursSincePrevious).toBe(10)
    expect(rows[0]!.daysSincePrevious).toBeNull()
    expect(rows[1]!.hoursSincePrevious).toBe(20) // 8 on the 3rd + 12 on the 5th
    expect(rows[1]!.daysSincePrevious).toBe(4)
    expect(rows[1]!.description).toBe('تفصيل')
  })
  it('leaves out a job with no generator', () => {
    expect(maintenanceLog([rep('2026-11-01', 5, { g: null, types: ['other'], id: 'x' })])).toEqual([])
  })
})
