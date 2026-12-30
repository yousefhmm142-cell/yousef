import { useEffect, useState } from 'react'
import {Skeleton} from '../../ui/fx/Skeleton'
import {usePageVisible} from '../../lib/motion'
import { clock12 } from '../../lib/format'
import { Button, Pill } from '../../ui/primitives'
import { Avatar } from '../../ui/primitives'
import { refreshSeals } from './repo'
import { listedTechnicians, sealStatusInfo, type Seal, type SealData, type SealGroup, type SealStatus } from './model'

export {SealsTabs} from './SealsTabs'

/** Shown while the seals are being read from the server for the first time on this device. */
export function SealsLoading() {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const id = window.setTimeout(() => setSlow(true), 12_000)
    return () => window.clearTimeout(id)
  }, [])
  return (
    <div className="seals seals-loading" aria-busy="true">
      <b role="status">جاري تحميل الأختام…</b>
      <Skeleton kind="cards"/>
      <span className="muted">أول مرة على هذا الجهاز فقط، وبعدها تفتح الصفحة فوراً.</span>
      {!navigator.onLine && <span className="muted">لا يوجد اتصال بالإنترنت الآن.</span>}
      {slow && navigator.onLine && (
        <>
          <span className="muted">التحميل أبطأ من العادة: النت ضعيف أو الخادم ما رد. بنعيد المحاولة لحالنا.</span>
          <Button variant="secondary" onClick={() => void refreshSeals()}>حاول هلأ</Button>
        </>
      )}
    </div>
  )
}

/** A seal number coloured by what happened to it. */
export function SealPill({ seal, hit, dim, skipped, onClick }: { seal: Seal; hit?: boolean; dim?: boolean; skipped?: boolean; onClick?(): void }) {
  const info = sealStatusInfo[seal.status]
  const content = (
    <>
      <i aria-hidden="true" />
      <span className="num">{seal.sealNo}</span>{seal.taskId && <small>مهمة</small>}
    </>
  )
  const title = `${seal.sealNo} · ${info.label}${skipped ? ' · قفز عنه: انسجّل اللي قبله واللي بعده' : ''}${seal.details ? ` · ${seal.details}` : ''}`
  return onClick ? (
    <button type="button" className="seal-pill" data-status={seal.status} data-hit={hit || undefined} data-dim={dim || undefined} data-skipped={skipped || undefined} title={title} onClick={onClick}>{content}</button>
  ) : (
    <span className="seal-pill" data-status={seal.status} data-hit={hit || undefined} data-dim={dim || undefined} title={title}>{content}</span>
  )
}

/** Seals left in stock, used, handed out... as one stacked bar. */
export function StackBar({ parts }: { parts: Array<{ status: SealStatus | 'bad'; n: number }> }) {
  const visible=usePageVisible()
  const total = parts.reduce((s, p) => s + p.n, 0) || 1
  return (
    <div className="stackbar" data-paused={!visible || undefined} role="img" aria-label={parts.map((p) => `${p.n}`).join(' / ')}>
      {parts.filter((p) => p.n > 0).map((p) => (
        <span key={p.status} data-status={p.status} style={{ flexGrow: p.n / total }} />
      ))}
    </div>
  )
}

export const dayLabel = (iso: string | null) => (iso ? new Intl.DateTimeFormat('ar-EG-u-nu-latn-ca-gregory', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`)) : '—')

export function StatusPill({ status }: { status: SealStatus }) {
  const i = sealStatusInfo[status]
  return <Pill tone={i.tone}>{i.label}</Pill>
}

export const groupTitle = (g: SealGroup, ordinal: (n: number) => string) => (g.batch ? `الدفعة ${ordinal(g.batch.batchNo)}` : 'في المخزن')

export { clock12 }

/** What is with a technician right now: the number to read first. */
function Held({ n, label }: { n: number; label: string }) {
  return (
    <span className="tech-count num" data-zero={n ? undefined : ''}>
      <b>{n}</b>
      <small>{label}</small>
    </span>
  )
}

/**
 * The technicians as a vertical list at the side (laptops): tap one to see only theirs. Each shows
 * what is still with them, so the busy ones stand out.
 */
export function TechNav({ data, value, onChange }: { data: SealData; value: string | null; onChange(id: string | null): void }) {
  const rows = listedTechnicians(data, value)
  const all = rows.reduce((n, r) => n + r.open, 0)
  return (
    <nav className="tech-nav" aria-label="الفنيون">
      <button type="button" className="tech-item" aria-current={value === null ? 'true' : undefined} onClick={() => onChange(null)}>
        <span className="tech-dot all">الكل</span>
        <span className="tech-text"><b>كل الفنيين</b><small className="num">{rows.length} {rows.length >= 3 && rows.length <= 10 ? 'فنيين' : 'فني'}</small></span>
        <Held n={all} label="بحوزتهم" />
      </button>
      {rows.map((r) => (
        <button key={r.id} type="button" className="tech-item" aria-current={value === r.id ? 'true' : undefined} onClick={() => onChange(value === r.id ? null : r.id)}>
          <Avatar name={r.name} size={36} />
          <span className="tech-text">
            <b>{r.name}</b>
            <small className="num">استلم {r.total} ختم</small>
          </span>
          <Held n={r.open} label="بحوزته" />
        </button>
      ))}
    </nav>
  )
}
