import { describe, expect, it } from 'vitest'
import { allPages } from './pages'

const server = (total: number) => (from: number, to: number) => Promise.resolve({ data: Array.from({ length: total }, (_, i) => i).slice(from, to + 1), error: null })

describe('allPages', () => {
  it('reads past the server row limit, in order, without repeats', async () => {
    const rows = await allPages<number>(server(2345))
    expect(rows).toHaveLength(2345)
    expect(rows?.at(-1)).toBe(2344)
    expect(new Set(rows).size).toBe(2345)
  })
  it('handles an exact multiple of the page and an empty table', async () => {
    expect(await allPages(server(2000))).toHaveLength(2000)
    expect(await allPages(server(0))).toEqual([])
  })
  it('never returns half a list', async () => {
    const failing = (from: number, to: number) => (from ? Promise.resolve({ data: null, error: 'x' }) : server(1500)(from, to))
    expect(await allPages(failing)).toBeNull()
  })
})
