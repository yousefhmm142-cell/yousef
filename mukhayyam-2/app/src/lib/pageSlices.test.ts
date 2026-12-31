import { describe, expect, it } from 'vitest'
import { pageSlices, type Span } from './pageSlices'

const rows = (from: number, n: number, h: number): Span[] => Array.from({ length: n }, (_, i) => [from + i * h, from + (i + 1) * h])

describe('pageSlices', () => {
  it('starts a page at every section', () => {
    expect(pageSlices([[10, 500], [500, 900]], [], 700)).toEqual([[10, 500], [500, 900]])
  })
  it('keeps a section that is only a little too tall on one page', () => {
    expect(pageSlices([[0, 800]], rows(0, 20, 40), 700)).toEqual([[0, 800]])
  })
  it('cuts a long one between rows', () => {
    expect(pageSlices([[0, 1600]], rows(0, 40, 40), 700)).toEqual([[0, 680], [680, 1360], [1360, 1600]])
  })
  it('does not cut through a block that holds rows', () => {
    expect(pageSlices([[0, 1000]], [[600, 800], [600, 650], [500, 600]], 700)).toEqual([[0, 600], [600, 1000]])
  })
})
