import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'

/**
 * A long table draws only its first rows (a weak phone chokes on hundreds); «show more» adds the next ones.
 * Printing always gets all of them. A change of `resetKey` (another filter or search) starts from the top again.
 */
export function useShowMore<T>(rows: T[], resetKey: string, step = 30) {
  const [state, setState] = useState({ key: resetKey, limit: step })
  const [printing, setPrinting] = useState(false)
  const limit = state.key === resetKey ? state.limit : step
  useEffect(() => {
    // flushSync: the rows must be on the page before the browser takes its picture of it.
    const before = () => flushSync(() => setPrinting(true))
    const after = () => setPrinting(false)
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => {
      window.removeEventListener('beforeprint', before)
      window.removeEventListener('afterprint', after)
    }
  }, [])
  const visible = printing ? rows : rows.slice(0, limit)
  return { visible, left: rows.length - visible.length, more: () => setState({ key: resetKey, limit: limit + step }) }
}
