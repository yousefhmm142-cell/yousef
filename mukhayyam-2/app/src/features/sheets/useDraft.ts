import { useCallback, useEffect, useRef, useState } from 'react'
import { same } from './merge'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'

const SAVE_DELAY_MS = 350

/**
 * Editing a daily form on the phone: every change is applied at once on screen and saved to the
 * device a moment later; pending typing is saved when the app goes to the background or the
 * screen closes, so nothing typed is lost.
 */
export function useDraft<T>(
  createInitial: () => T,
  save: (doc: T, seen: T) => Promise<T | void>,
  alreadyStored: boolean,
  others?: {
    /** The copy on this device, which changes when someone else's figures arrive. */
    stored: T | null
    /** The same, read afresh. */
    read(): Promise<T | undefined>
    join(base: T, mine: T, theirs: T): T
  },
) {
  const [doc, setDoc] = useState<T>(createInitial)
  const latest = useRef(doc)
  // The last stored copy this screen has taken in (a new form starts from its own blank one).
  const seen = useRef<T>(others?.stored ?? doc)
  const shared = useRef(others)
  shared.current = others
  const chain = useRef<Promise<unknown>>(Promise.resolve())
  const timer = useRef<number | undefined>(undefined)
  const saveRef = useRef(save)
  saveRef.current = save
  const [saveState, setSaveState] = useState<SaveState>(alreadyStored ? 'saved' : 'idle')

  // Saving and taking in others' figures happen one at a time, so each of them reads a stored copy
  // at least as new as the one this screen last took in (an older one would look like a clearing).
  const inTurn = useCallback((job: () => Promise<void>) => {
    const next = chain.current.then(job)
    chain.current = next.catch(() => undefined)
    return next
  }, [])

  /** «theirs» into the open form: what was typed since «base» stays. */
  const take = useCallback((base: T, theirs: T) => {
    if (!shared.current) return
    const next = shared.current.join(base, latest.current, theirs)
    if (same(next, latest.current)) return
    latest.current = next
    setDoc(next)
  }, [])

  const flush = useCallback(() => {
    window.clearTimeout(timer.current)
    timer.current = undefined
    return inTurn(async () => {
      const sent = latest.current
      try {
        setSaveState('saving')
        const saved = await saveRef.current(sent, seen.current)
        if (saved) {
          // Saving may have brought in someone else's figures: show them too.
          take(sent, saved)
          seen.current = saved
        }
        setSaveState('saved')
      } catch {
        setSaveState('error')
      }
    })
  }, [inTurn, take])

  // Someone else is on the same day: their figures come into the open form.
  const stored = others?.stored
  useEffect(() => {
    if (!stored) return
    void inTurn(async () => {
      const now = await shared.current?.read()
      if (!now || same(now, seen.current)) return
      take(seen.current, now)
      seen.current = now
    })
  }, [stored, inTurn, take])

  const update = useCallback(
    (change: (draft: T) => void) => {
      const next = structuredClone(latest.current)
      change(next)
      latest.current = next
      setDoc(next)
      setSaveState('saving')
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => void flush(), SAVE_DELAY_MS)
    },
    [flush],
  )

  useEffect(() => {
    const onHide = () => {
      if (timer.current !== undefined) void flush()
    }
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onHide)
    return () => {
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onHide)
      onHide()
    }
  }, [flush])

  return { doc, update, flush, saveState, latest }
}
