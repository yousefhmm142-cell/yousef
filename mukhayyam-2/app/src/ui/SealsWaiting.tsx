import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { CloudUpload } from 'lucide-react'
import { isDemo } from '../config'
import { flushSealQueue, getSealQueue } from '../features/seals/repo'
import { useOnline } from '../lib/useOnline'

/** A save normally leaves within a second or two; past this it is worth saying. */
const QUIET_MS = 6_000

/**
 * Seal changes written on this device that the others cannot see yet. Without this the writer sees
 * her batch closed while everyone else still sees it open, and nothing tells her.
 */
export function SealsWaiting() {
  const online = useOnline()
  const queue = useLiveQuery(getSealQueue, [])
  const [now, setNow] = useState(() => Date.now())
  const [busy, setBusy] = useState(false)
  const first = queue?.[0]
  useEffect(() => {
    if (!first) return
    setNow(Date.now())
    const id = window.setTimeout(() => setNow(Date.now()), QUIET_MS + 500)
    return () => window.clearTimeout(id)
  }, [first?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Without internet the bar above already says so.
  if (isDemo || !online || !queue || !first) return null
  if (!first.fault && now - (first.at ?? 0) < QUIET_MS) return null
  return (
    <div className="sync-notice warn rejected-notice seals-waiting" role="status">
      <CloudUpload size={18} aria-hidden="true" />
      <span>
        <b>{queue.length}</b> من تغييرات الأختام على هالجهاز لسا ما وصلت للباقي.
        {first.fault && <> الخادم رجّع خطأ ({first.fault})، وبنضل نعيد المحاولة.</>}
      </span>
      <button type="button" className="btn" disabled={busy} onClick={() => { setBusy(true); void flushSealQueue().finally(() => setBusy(false)) }}>
        {busy ? 'يُرسل…' : 'ابعت هلأ'}
      </button>
    </div>
  )
}
