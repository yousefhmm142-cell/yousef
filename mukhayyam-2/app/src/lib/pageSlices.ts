export type Span = readonly [top: number, bottom: number]

/**
 * Where each PDF page starts and ends, in the drawn form's own pixels. Every section starts a page.
 * One a little taller than a page stays whole (it is shrunk to fit); a longer one is cut between
 * rows, never through one.
 */
export function pageSlices(sections: Span[], rows: Span[], usable: number, fit = 1.2): Span[] {
  const pages: Span[] = []
  const inside = (y: number) => rows.some(([top, bottom]) => top + 1 < y && y < bottom - 1)
  for (const [top, bottom] of sections) {
    let start = top
    while (bottom - start > usable * fit) {
      const limit = start + usable
      const cut = rows.reduce((best, [, b]) => (b > start && b <= limit && b > best && !inside(b) ? b : best), start)
      const end = cut > start ? cut : limit
      pages.push([start, end])
      start = end
    }
    if (bottom - start > 1) pages.push([start, bottom])
  }
  return pages
}
