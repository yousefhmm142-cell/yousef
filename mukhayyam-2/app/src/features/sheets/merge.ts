// Two people may fill the same day at once (the site and the manager, or two phones). Each device
// keeps the server's copy it typed over (`base`): what was changed here since wins, everything else
// is taken from the server, line by line and box by box. Nobody's figures are wiped by another's save.

type Obj = Record<string, unknown>

/**
 * The lists of lines in a sheet, matched by what a line is rather than by the id each device made up.
 * Only runs and maintenance entries can be removed by a person; the others are the day's fixed list.
 */
const LISTS: Record<string, { key: string; removable?: boolean }> = {
  fuel: { key: 'fuelTypeId' },
  generators: { key: 'generatorId' },
  zones: { key: 'zoneId' },
  runs: { key: 'runNo', removable: true },
  maintenance: { key: 'id', removable: true },
}

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const blank = (v: unknown): boolean => v === null || v === undefined || v === '' || (Array.isArray(v) && v.every(blank))

/** Equal content; the order of an object's keys does not matter. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]))
  return isObj(a) && isObj(b) && [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => same(a[k], b[k]))
}

function value(base: unknown, mine: unknown, theirs: unknown, name: string): unknown {
  const list = LISTS[name]
  if (list && Array.isArray(mine) && Array.isArray(theirs)) return lines(base as Obj[] | undefined, mine as Obj[], theirs as Obj[], list)
  // Objects are always gone through field by field: taking one side whole would skip the rules for lines.
  if (isObj(mine) && isObj(theirs)) {
    const b = isObj(base) ? base : undefined
    const out: Obj = {}
    for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
      const v = value(b?.[k], mine[k], theirs[k], k)
      if (v !== undefined) out[k] = v
    }
    return out
  }
  if (same(mine, theirs)) return mine
  if (base !== undefined) {
    if (same(mine, base)) return theirs
    if (same(theirs, base)) return mine
  } else if (blank(mine) && !blank(theirs)) return theirs
  if (Array.isArray(mine) && Array.isArray(theirs) && mine.length === theirs.length) {
    const b = Array.isArray(base) && base.length === mine.length ? base : undefined
    return mine.map((x, i) => value(b?.[i], x, theirs[i], ''))
  }
  return mine
}

function lines(base: Obj[] | undefined, mine: Obj[], theirs: Obj[], { key, removable }: { key: string; removable?: boolean }): Obj[] {
  const by = (rows: Obj[] = []) => new Map(rows.map((r) => [r[key], r]))
  const b = by(base)
  const t = by(theirs)
  const m = by(mine)
  /** A line only one side has stays, unless the other side removed it and this one never touched it. */
  const stays = (row: Obj) => !removable || !b.has(row[key]) || !same(row, b.get(row[key]))
  const out: Obj[] = []
  for (const row of mine) {
    const other = t.get(row[key])
    // The server's id for the line, so both devices write the same one.
    if (other) out.push({ ...(value(b.get(row[key]), row, other, '') as Obj), id: other.id })
    else if (stays(row)) out.push(row)
  }
  for (const row of theirs) if (!m.has(row[key]) && stays(row)) out.push(row)
  // A zone or generator always keeps a run: a half-sent copy without any must not take the last one away.
  if (key === 'runNo' && !out.length) return mine
  return key === 'runNo' ? out.sort((x, y) => Number(x.runNo) - Number(y.runNo)) : out
}

interface Held {
  id: string
  updatedAt: string
  syncedAt?: string
  base?: object
}

/** A sheet as the server has it: without what only this device keeps. */
export function serverCopy<T extends object>(doc: T): T {
  const copy = { ...doc } as T & { base?: unknown; syncedAt?: unknown }
  delete copy.base
  delete copy.syncedAt
  return copy
}

/** What to remember before changing a sheet: the server's copy it starts from, if it is known. */
export const baseOf = (current: Held | undefined): object | undefined =>
  !current ? undefined : current.syncedAt === current.updatedAt ? serverCopy(current) : current.base

/** «mine» with everything that changed in «theirs» and was not changed here. Keeps this device's own bookkeeping. */
export function mergeDocs<T extends Held>(base: object | undefined, mine: T, theirs: T): T {
  // The time of the last write and the local bookkeeping are not figures anyone typed.
  const figures = (doc: object) => {
    const copy = serverCopy(doc) as Obj
    delete copy.updatedAt
    return copy
  }
  const merged = value(base && figures(base), figures(mine), figures(theirs), '') as Obj
  const out = { ...merged, id: theirs.id, updatedAt: mine.updatedAt } as T
  if (mine.syncedAt !== undefined) out.syncedAt = mine.syncedAt
  if (mine.base !== undefined) out.base = mine.base
  return out
}
