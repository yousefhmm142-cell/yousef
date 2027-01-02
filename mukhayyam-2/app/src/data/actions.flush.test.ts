import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ meta: new Map<string, unknown>(), sent: [] as string[], said: [] as string[] }))
vi.mock('../config', () => ({ isDemo: false }))
vi.mock('./db', () => ({
  getMeta: async (k: string) => state.meta.get(k),
  setMeta: async (k: string, v: unknown) => {
    state.meta.set(k, v)
  },
}))
vi.mock('./rejected', () => ({ rememberRejected: async () => true }))
vi.mock('./supabase', () => ({
  getSupabase: () => ({
    from: (table: string) => {
      const done = () => (state.sent.push(table), Promise.resolve({ data: [{ id: '1' }], error: null, status: 201 }))
      return { insert: () => ({ select: () => ({ abortSignal: done }) }) }
    },
  }),
}))

import { flushActions, getActions, onActionsSent } from './actions'

const insert = (id: string) => ({ id, table: 'tasks', op: 'insert' as const, row: { id }, label: id })

beforeEach(() => {
  state.meta.clear()
  state.sent = []
  state.said = []
  vi.stubGlobal('navigator', { onLine: true })
  vi.stubGlobal('window', { dispatchEvent: (e: CustomEvent) => state.said.push(e.detail.text) })
})

describe('sending what waited', () => {
  // The task and attendance pages read again after a send, and their reading first asks for the line to
  // be sent. While that waited inside the sending itself, nothing was ever sent or read again.
  it('lets a page that reads after sending ask for the line again', async () => {
    let read = 0
    const off = onActionsSent(async () => {
      await flushActions()
      read++
    })
    state.meta.set('actions:queue', [insert('a')])
    await flushActions()
    expect(read).toBe(1)
    expect(state.said).toHaveLength(1)

    state.meta.set('actions:queue', [insert('b')])
    await flushActions()
    expect(await getActions()).toEqual([])
    expect(state.sent).toEqual(['tasks', 'tasks'])
    off()
  }, 2000)
})
