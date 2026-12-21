import { describe, expect, it } from 'vitest'
import { matchesWatch, readingDiff, sortWatches, watchStatement, type WatchIntake } from './model'

const w = (o: Partial<WatchIntake>): WatchIntake => ({ id: 'a', number: 1, customerName: 'محمد أحمد', customerPhone: '0599123456', customerArea: '', boardNo: '', watchNo: 'A-77', purpose: 'check', notes: '', status: 'received', receivedAt: '2026-12-21T08:00:00Z', receivedBy: null, testingAt: null, testedAt: null, testedBy: null, readingBefore: null, readingAfter: null, testNotes: '', installedAt: null, installedBy: null, installNote: '', deliveredAt: null, deliveredBy: null, ...o })

describe('watches', () => {
  it('finds a watch by name, phone, watch number or its number', () => {
    expect(matchesWatch(w({}), 'محمد')).toBe(true)
    expect(matchesWatch(w({}), '0599')).toBe(true)
    expect(matchesWatch(w({}), 'a-77')).toBe(true)
    expect(matchesWatch(w({ number: 12 }), '#12')).toBe(true)
    expect(matchesWatch(w({}), 'غيره')).toBe(false)
  })
  it('keeps what is with the office before what was handed back, newest first', () => {
    const r = sortWatches([w({ id: 'd', status: 'delivered', receivedAt: '2026-12-22T00:00:00Z' }), w({ id: 'o1', receivedAt: '2026-12-20T00:00:00Z' }), w({ id: 'o2', receivedAt: '2026-12-21T00:00:00Z' })])
    expect(r.map((x) => x.id)).toEqual(['o2', 'o1', 'd'])
  })
  it('gives the difference of the readings, only when both exist', () => {
    expect(readingDiff({ readingBefore: 100.2, readingAfter: 101.7 })).toBe(1.5)
    expect(readingDiff({ readingBefore: 100, readingAfter: null })).toBeNull()
  })
  it('builds the statement of a period, oldest first, with counts', () => {
    const list = [
      w({ id: 'a', receivedAt: '2026-12-10T09:00:00+02:00' }),
      w({ id: 'b', receivedAt: '2026-12-12T09:00:00+02:00', purpose: 'new_subscription', status: 'delivered' }),
      w({ id: 'c', receivedAt: '2026-12-20T09:00:00+02:00' }),
    ]
    const s = watchStatement(list, { from: '2026-12-09', to: '2026-12-15' })
    expect(s.rows.map((x) => x.id)).toEqual(['a', 'b'])
    expect(s.byPurpose.find((p) => p.key === 'new_subscription')?.count).toBe(1)
    expect(s.byStatus.find((p) => p.key === 'delivered')?.count).toBe(1)
    expect(watchStatement(list, { from: '', to: '', purpose: 'check' }).total).toBe(2)
  })
})
