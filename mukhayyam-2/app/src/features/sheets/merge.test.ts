import { describe, expect, it } from 'vitest'
import { applyAutoHours, emptyZoneRun, mergeSheet, newSheet, type DistributionSheet } from '../distribution/model'
import { mergeReport, newReport, type SiteReport } from '../generation/model'
import { baseOf, mergeDocs, same } from './merge'

const zones = [
  { id: 1, name: 'أ', isActive: true, sortOrder: 1 },
  { id: 2, name: 'ب', isActive: true, sortOrder: 2 },
]
const sheet = () => newSheet('2027-01-02', zones, 'me', null, '2027-01-02T08:00:00Z')
const edit = (from: DistributionSheet, change: (s: DistributionSheet) => void) => {
  const next = structuredClone(from)
  change(next)
  return applyAutoHours(next)
}
const load = (s: DistributionSheet, zone: number, band: number) => s.zones[zone]!.bands[band]![0]
const type = (zone: number, band: number, value: number) => (s: DistributionSheet) => {
  s.zones[zone]!.bands[band]![0] = value
}

describe('two people on one day', () => {
  const server = sheet()

  it('keeps what each typed, even in the same zone', () => {
    const merged = mergeSheet(server, edit(server, type(0, 0, 111)), edit(server, type(0, 1, 222)))
    expect([load(merged, 0, 0), load(merged, 0, 1)]).toEqual([111, 222])
  })
  it('lets the one saving win the same box', () => {
    expect(load(mergeSheet(server, edit(server, type(0, 0, 5)), edit(server, type(0, 0, 9))), 0, 0)).toBe(5)
  })
  it('keeps a box emptied here empty, and takes one emptied there', () => {
    const full = edit(server, type(0, 0, 7))
    const cleared = edit(full, (s) => { s.zones[0]!.bands[0]![0] = null })
    expect(load(mergeSheet(full, cleared, full), 0, 0)).toBeNull()
    expect(load(mergeSheet(full, full, cleared), 0, 0)).toBeNull()
  })
  it('without a remembered copy, fills the blanks from the other side', () => {
    const merged = mergeSheet(undefined, edit(server, type(0, 0, 111)), edit(server, type(1, 2, 222)))
    expect([load(merged, 0, 0), load(merged, 1, 2)]).toEqual([111, 222])
  })
  it('takes the ids the server has for the same zone, so both write the same lines', () => {
    const other = sheet() // made on another device: other ids
    const merged = mergeSheet(undefined, edit(server, type(0, 0, 1)), other)
    expect(merged.id).toBe(other.id)
    expect(merged.zones.map((z) => z.id)).toEqual(other.zones.map((z) => z.id))
    expect(merged.zones[0]!.runs[0]!.id).toBe(other.zones[0]!.runs[0]!.id)
  })
  it('keeps both the run times typed there and the load typed here, and works the hours out again', () => {
    const merged = mergeSheet(server, edit(server, type(0, 0, 3)), edit(server, (s) => { Object.assign(s.zones[0]!.runs[0]!, { start: '06:00', end: '09:00' }) }))
    expect(merged.zones[0]!.supplyHours).toBe(3)
    expect(load(merged, 0, 0)).toBe(3)
  })
  it('does not bring back a run removed here, and keeps one added there', () => {
    const two = edit(server, (s) => { s.zones[0]!.runs.push(emptyZoneRun(2)); Object.assign(s.zones[0]!.runs[1]!, { start: '10:00', end: '11:00' }) })
    const one = edit(two, (s) => { s.zones[0]!.runs.pop() })
    expect(mergeSheet(two, one, two).zones[0]!.runs).toHaveLength(1)
    expect(mergeSheet(server, edit(server, type(1, 0, 1)), two).zones[0]!.runs).toHaveLength(2)
  })
  it('keeps the run on screen when the other copy has its zones but no runs yet', () => {
    const halfSent = edit(server, (s) => { for (const z of s.zones) z.runs = [] })
    expect(mergeSheet(server, edit(server, type(0, 0, 4)), halfSent).zones[0]!.runs).toHaveLength(1)
  })
  // The header reaches the server before its lines: a look in between must not empty the screen.
  it('never drops the day\'s zones because the other copy has none yet', () => {
    const typed = edit(server, type(0, 0, 4))
    expect(mergeSheet(typed, typed, { ...server, zones: [] }).zones).toHaveLength(2)
  })
})

describe('the generation report', () => {
  const blank = newReport('2027-01-02', [{ id: 1, name: 'سولار', isActive: true, sortOrder: 1 }], [], 'me', null, '2027-01-02T08:00:00Z')
  const edit = (change: (r: SiteReport) => void) => {
    const next = structuredClone(blank)
    change(next)
    return next
  }
  it('merges the fuel line box by box and works the consumption out again', () => {
    const merged = mergeReport(blank, edit((r) => { r.fuel[0]!.openingBalance = 900 }), edit((r) => { r.fuel[0]!.closingBalance = 500; r.generalNotes = 'ملاحظة' }))
    expect(merged.fuel[0]).toMatchObject({ openingBalance: 900, closingBalance: 500, totalQty: 900, consumption: 400 })
    expect(merged.generalNotes).toBe('ملاحظة')
  })
  it('keeps both maintenance entries added on two devices', () => {
    const entry = (id: string) => ({ id, generatorId: 1, oilNewLiters: null, oilUsedLiters: null, types: [], description: id })
    const merged = mergeReport(blank, edit((r) => { r.maintenance = [entry('a')] }), edit((r) => { r.maintenance = [entry('b')] }))
    expect(merged.maintenance.map((m) => m.id)).toEqual(['a', 'b'])
  })
})

describe('remembering the server copy', () => {
  const doc = { id: 'x', updatedAt: '2', syncedAt: '2', n: 1 }
  it('takes it from an unchanged sheet, and keeps the first one while changes wait', () => {
    expect(baseOf(doc)).toEqual({ id: 'x', updatedAt: '2', n: 1 })
    expect(baseOf({ ...doc, updatedAt: '3', base: { n: 0 } } as never)).toEqual({ n: 0 })
    expect(baseOf(undefined)).toBeUndefined()
  })
  it('keeps this device\'s bookkeeping through a merge', () => {
    const merged = mergeDocs(undefined, { ...doc, updatedAt: '5' }, { ...doc, updatedAt: '9', syncedAt: '9' })
    expect(merged).toMatchObject({ updatedAt: '5', syncedAt: '2' })
    expect(same({ a: 1, b: [null] }, { b: [null], a: 1 })).toBe(true)
  })
})
