import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Seal } from './model'

const state = vi.hoisted(() => ({
  meta: new Map<string, unknown>(),
  replies: [] as Array<Record<string, unknown>>,
  sent: [] as string[],
  refused: vi.fn(),
}))
vi.mock('../../config', () => ({ isDemo: false }))
vi.mock('../generation/repo', () => ({ useEmployeeNames: () => new Map() }))
vi.mock('../../data/db', () => ({
  db: {},
  getMeta: async (k: string) => state.meta.get(k),
  setMeta: async (k: string, v: unknown) => {
    state.meta.set(k, v)
  },
}))
vi.mock('../../data/rejected', () => ({ rememberRejected: async (row: unknown) => (state.refused(row), true) }))
vi.mock('../../data/supabase', () => {
  // Reading back fails here (no server): only the sending is under test.
  const read = { select: () => read, eq: () => read, then: (ok: (v: unknown) => unknown) => Promise.resolve({ error: {}, count: null }).then(ok) }
  return {
    getSupabase: () => ({
      from: () => read,
      channel: () => ({ on: () => undefined, subscribe: () => undefined, send: () => undefined }),
      rpc: (fn: string, args: { p_seal: number }) => {
        state.sent.push(`${fn}:${args.p_seal}`)
        const reply = state.replies.shift() ?? { data: null, error: null, status: 200 }
        return { abortSignal: () => Promise.resolve(reply) }
      },
    }),
  }
})

import { flushSealQueue, passing } from './repo'
import { looseTitle } from './model'

const op = (id: string, seal: number) => ({ id, fn: 'seal_record', args: { p_seal: seal } })
const queued = () => (state.meta.get('seals:queue') as { id: string; fault?: string }[]).map((o) => o.id)

beforeEach(() => {
  state.meta.clear()
  state.replies = []
  state.sent = []
  state.refused.mockReset()
  state.meta.set('seals:queue', [op('a', 1), op('b', 2)])
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('window', { dispatchEvent: vi.fn(), setTimeout, clearTimeout })
})

describe('sending seal changes', () => {
  it('keeps the order and the change when the server has a passing fault', async () => {
    state.replies.push({ error: { code: '57014', message: 'canceling statement due to statement timeout' }, status: 500 })
    await flushSealQueue()
    expect(queued()).toEqual(['a', 'b'])
    expect((state.meta.get('seals:queue') as { fault?: string }[])[0]!.fault).toBe('500 57014')
    expect(state.refused).not.toHaveBeenCalled()
  })
  // This once stopped the line for good, silently: every later save stayed on the writer's device.
  it('does not let an unknown refusal block the changes behind it', async () => {
    state.replies.push({ error: { code: '23514', message: 'new row violates check constraint' }, status: 400 })
    await flushSealQueue()
    expect(queued()).toEqual([])
    expect(state.sent).toEqual(['seal_record:1', 'seal_record:2'])
    expect(state.refused).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }))
    // What she saw as done was refused: the next look reads everything again from the server.
    expect(state.meta.get('pull:seals2')).toBe('')
  })
  it('tells a passing fault from a refusal', () => {
    for (const status of [0, 401, 408, 429, 500, 503]) expect(passing({ code: 'x' }, status)).toBe(true)
    expect(passing({ code: 'PGRST202' }, 404)).toBe(true)
    expect(passing({ code: 'P0001' }, 400)).toBe(false)
    expect(passing({ code: '22P02' }, 400)).toBe(false)
    expect(passing({ code: '42501' }, 403)).toBe(false)
  })
})

describe('heading of seals in no batch', () => {
  const of = (...statuses: Seal['status'][]) => looseTitle(statuses.map((status, sealNo) => ({ status, sealNo }) as Seal))
  it('does not say «damaged» unless one is', () => {
    expect(of('in_stock', 'in_stock')).toBe('في المخزن')
    expect(of('issued', 'used')).toBe('أختام بدون دفعة')
    expect(of('in_stock', 'used')).toBe('في المخزن / أختام بدون دفعة')
    expect(of('damaged')).toBe('تالف قبل الصرف')
    expect(of('in_stock', 'damaged', 'lost')).toBe('في المخزن / تالف أو ضائع قبل الصرف')
  })
})
