import { describe, expect, it } from 'vitest'
import { computeAlerts } from './alerts'
import { applyAutoFigures, defaultAlertSettings, expectedConsumption, hoursFromRuns, newReport, overdrawnFuel, reconcileReport, type Generator, type SiteReport } from './model'
import { reportToRows } from './remote'

const fuelTypes = [{ id: 1, name: 'سولار صناعي', isActive: true, sortOrder: 1 }]
const gens: Generator[] = [
  { id: 1, name: 'المولد 1', brand: 'Perkins', model: null, capacityKva: 500, litersPerHour: 60, isActive: true, sortOrder: 1 },
  { id: 2, name: 'المولد 2', brand: 'Cummins', model: null, capacityKva: 400, litersPerHour: 40, isActive: true, sortOrder: 2 },
]
const blank = (date: string) => newReport(date, fuelTypes, gens, 'op', null, `${date}T08:00:00Z`)

describe('worked-out report figures', () => {
  it('upgrades a legacy local draft without shifting readings or losing other fields',()=>{
    const r=blank('2026-10-30')
    r.generators[0]!.bandLoads=[10,20,30,40,50,60]
    r.generators[0]!.notes='ملاحظة محفوظة'
    const next=reconcileReport(r,fuelTypes,gens)
    expect(next.generators[0]!.bandLoads).toEqual([10,20,30,40,50,60,null])
    expect(next.generators[0]!.notes).toBe('ملاحظة محفوظة')
    expect(r.generators[0]!.bandLoads).toHaveLength(6)
    expect(reconcileReport(next,fuelTypes,gens)).toBe(next)
  })

  it('opening from yesterday and total by themselves; the remaining is typed and the consumption follows', () => {
    const yesterday = blank('2026-10-29')
    yesterday.fuel[0]!.closingBalance = 3600
    const r = blank('2026-10-30')
    r.fuel[0]!.receivedQty = 2000
    r.fuel[0]!.closingBalance = 4780
    applyAutoFigures(r, yesterday)
    expect(r.fuel[0]).toMatchObject({ openingBalance: 3600, totalQty: 5600, closingBalance: 4780, consumption: 820 })
  })
  it('first report: the typed opening balance is kept', () => {
    const r = blank('2026-10-30')
    r.fuel[0]!.openingBalance = 2600
    applyAutoFigures(r, null)
    expect(r.fuel[0]).toMatchObject({ openingBalance: 2600, totalQty: 2600, closingBalance: null, consumption: null })
  })
  it('running hours from run times, past midnight too', () => {
    const r = blank('2026-10-30')
    r.generators[0]!.runs = [
      { id: 'a', runNo: 1, start: '06:00', end: '14:30' },
      { id: 'b', runNo: 2, start: '20:00', end: '01:00' },
    ]
    expect(hoursFromRuns(r.generators[0]!)).toBe(13.5)
    r.generators[1]!.didRun = false
    applyAutoFigures(r, null)
    expect(r.generators[0]!.runHours).toBe(13.5)
    expect(r.generators[1]!.runHours).toBeNull()
  })
  it('compares typed consumption with hours × liters per hour', () => {
    const r = blank('2026-10-30')
    r.generators[0]!.runs = [{ id: 'a', runNo: 1, start: '06:00', end: '16:00' }]
    r.generators[1]!.runs = [{ id: 'b', runNo: 1, start: '16:00', end: '21:00' }]
    r.fuel[0]!.openingBalance = 3000
    r.fuel[0]!.closingBalance = 1900
    applyAutoFigures(r, null)
    const map = new Map(gens.map((g) => [g.id, g]))
    expect(expectedConsumption(r, map)).toBe(800) // 10 h × 60 + 5 h × 40
    const alert = computeAlerts(r, { history: [], generators: map, fuelNames: new Map([[1, 'سولار']]), settings: defaultAlertSettings })
      .find((a) => a.kind === 'expected_consumption')
    expect(alert?.level).toBe('danger')
    expect(alert?.title).toBe('الاستهلاك أعلى من المتوقع')
    r.fuel[0]!.closingBalance = 2180
    applyAutoFigures(r, null)
    expect(computeAlerts(r, { history: [], generators: map, fuelNames: new Map(), settings: defaultAlertSettings }).some((a) => a.kind === 'expected_consumption')).toBe(false)
  })
})

describe('more left than there was', () => {
  const report = (closing: number) =>
    applyAutoFigures(
      { id: 'r', reportDate: '2027-01-02', fuel: [{ id: 'f', fuelTypeId: 1, openingBalance: 7000, receivedQty: null, totalQty: null, closingBalance: closing, consumption: null, shipmentNo: '', notes: '' }], generators: [], maintenance: [], generalNotes: '' } as unknown as SiteReport,
      null,
    )
  it('is pointed out before sending', () => {
    expect(overdrawnFuel(report(8888)).map((f) => f.fuelTypeId)).toEqual([1])
    expect(overdrawnFuel(report(6000))).toEqual([])
  })
  // The server refuses a negative consumption, and that once kept the whole report on the operator's phone.
  it('still goes up: the typed figures, without the impossible one', () => {
    const row = (closing: number) => reportToRows(report(closing)).children.find((c) => c.table === 'site_report_fuel')!.rows[0] as unknown as { closing_balance: number; consumption: number | null }
    expect(row(8888)).toMatchObject({ closing_balance: 8888, consumption: null })
    expect(row(6000)).toMatchObject({ closing_balance: 6000, consumption: 1000 })
  })
})
