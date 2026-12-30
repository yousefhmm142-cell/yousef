/**
 * The server answers at most 1000 rows to one request, silently. A read that can grow past that asks page
 * after page. `build` must order by something unique, so no row is skipped or repeated between pages.
 * Returns null when any page fails (never half a list).
 */
export async function allPages<T>(build: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>, size = 1000): Promise<T[] | null> {
  const rows: T[] = []
  for (let from = 0; ; from += size) {
    const { data, error } = await build(from, from + size - 1)
    if (error || !data) return null
    const page = data as T[]
    rows.push(...page)
    if (page.length < size) return rows
  }
}
