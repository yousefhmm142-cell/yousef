import { FileSpreadsheet, Printer, Wrench } from 'lucide-react'
import { useMemo, useState } from 'react'
import { describeDay, type ISODate } from '../../lib/dates'
import { formatAmount } from '../../lib/numbers'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { Chip } from '../../ui/form'
import { Skeleton } from '../../ui/fx/Skeleton'
import { Button } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { downloadExcel } from '../reports/excel'
import type { Section } from '../reports/build'
import { RangeFilter } from '../sheets/RangeFilter'
import { maintenanceLog, typesText } from './maintenanceLog'
import { MAINTENANCE_TYPES, type MaintenanceType } from './model'
import { useAllReports, useGenerators } from './repo'

/**
 * The maintenance record of every generator in date order: what was done, when, with how much oil, and how many
 * running hours and days it had been since the job before. Filled from the maintenance step of the daily report.
 */
export function MaintenanceLogPage() {
  useDocumentTitle('سجل الصيانة')
  const toast = useToast()
  const reports = useAllReports()
  const generators = useGenerators()
  const [genId, setGenId] = useState<number | 'all'>('all')
  const [kind, setKind] = useState<MaintenanceType | 'all'>('all')
  const [newestFirst, setNewestFirst] = useState(true)
  const [from, setFrom] = useState<ISODate | ''>('')
  const [to, setTo] = useState<ISODate | ''>('')
  const [busy, setBusy] = useState(false)

  const all = useMemo(() => (reports ? maintenanceLog(reports) : null), [reports])
  const names = useMemo(() => new Map((generators ?? []).map((g) => [g.id, g] as const)), [generators])
  const shown = useMemo(() => {
    const rows = (all ?? []).filter((r) => (genId === 'all' || r.generatorId === genId) && (kind === 'all' || r.types.includes(kind)) && (!from || r.date >= from) && (!to || r.date <= to))
    return newestFirst ? [...rows].reverse() : rows
  }, [all, genId, kind, from, to, newestFirst])
  const groups = useMemo(() => {
    const ids = [...new Set(shown.map((r) => r.generatorId))]
    return ids.map((id) => ({ id, rows: shown.filter((r) => r.generatorId === id) }))
  }, [shown])
  const gName = (id: number) => names.get(id)?.name ?? `مولد ${id}`

  async function excel() {
    setBusy(true)
    try {
      const section: Section = {
        key: 'maintenance',
        title: 'سجل الصيانة',
        columns: ['المولد', 'التاريخ', 'نوع الصيانة', 'زيت جديد (لتر)', 'زيت مستعمل (لتر)', 'ساعات التشغيل منذ آخر صيانة', 'أيام منذ آخر صيانة', 'التفاصيل'],
        rows: shown.map((r) => [gName(r.generatorId), r.date, typesText(r.types), r.oilNewLiters, r.oilUsedLiters, r.hoursSincePrevious, r.daysSincePrevious, r.description]),
      }
      await downloadExcel([section], 'نظام مخيم 2 · سجل الصيانة', 'mukhayyam2-maintenance-log.xlsx')
      toast('نُزّل ملف Excel')
    } catch {
      toast('تعذّر تجهيز الملف', 'danger')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="maint-log">
      <header className="ph">
        <div>
          <h1>سجل الصيانة</h1>
          <p className="muted">كل صيانة تمت لكل مولد بترتيب التاريخ: نوعها، الزيت، وكم ساعة اشتغل المولد من آخر صيانة. بتنسجّل من خطوة «الصيانة» بتقرير اليوم.</p>
        </div>
        <div className="ph-actions">
          <Button variant="secondary" icon={<Printer size={17} />} onClick={() => window.print()}>طباعة / PDF</Button>
          <Button variant="primary" icon={<FileSpreadsheet size={17} />} busy={busy} disabled={!shown.length} onClick={() => void excel()}>Excel</Button>
        </div>
      </header>

      <section className="card ml-filters">
        <div className="ml-row">
          <b>المولد</b>
          <Chip pressed={genId === 'all'} onClick={() => setGenId('all')}>كل المولدات</Chip>
          {(generators ?? []).filter((g) => g.isActive || (all ?? []).some((r) => r.generatorId === g.id)).map((g) => <Chip key={g.id} pressed={genId === g.id} onClick={() => setGenId(g.id)}>{g.name}</Chip>)}
        </div>
        <div className="ml-row">
          <b>النوع</b>
          <Chip pressed={kind === 'all'} onClick={() => setKind('all')}>الكل</Chip>
          {MAINTENANCE_TYPES.map((t) => <Chip key={t.value} pressed={kind === t.value} onClick={() => setKind(t.value)}>{t.label}</Chip>)}
        </div>
        <div className="ml-row">
          <b>الترتيب</b>
          <Chip pressed={newestFirst} onClick={() => setNewestFirst(true)}>الأحدث أول</Chip>
          <Chip pressed={!newestFirst} onClick={() => setNewestFirst(false)}>الأقدم أول (تسلسل تاريخي)</Chip>
        </div>
      </section>
      <RangeFilter from={from} to={to} onChange={(f, t) => { setFrom(f); setTo(t) }} />

      {!all || !generators ? (
        <Skeleton kind="list" />
      ) : shown.length === 0 ? (
        <div className="empty card"><Wrench size={28} aria-hidden="true" /><h3>{all.length ? 'ما في صيانات بهالفلتر' : 'ما في صيانة مسجّلة لسا'}</h3><p>{all.length ? 'غيّر الفلتر أو امسح الفترة.' : 'أول صيانة بتسجّلها بتقرير اليوم (خطوة الصيانة) بتظهر هون.'}</p></div>
      ) : (
        <>
          <p className="muted num">{shown.length} صيانة{genId === 'all' ? ` لـ ${groups.length} مولد` : ''}</p>
          {groups.map(({ id, rows }) => (
            <section key={id} className="card ml-gen">
              <div className="card-h"><span className="ico-round"><Wrench size={16} /></span><h2>{gName(id)}<small className="muted"> {names.get(id)?.brand ?? ''}</small></h2><span className="meta num">{rows.length} صيانة</span></div>
              <ol className="ml-timeline">
                {rows.map((r) => (
                  <li key={r.id}>
                    <i aria-hidden="true" />
                    <div className="ml-when"><b>{describeDay(r.date).weekday}</b><span className="num">{describeDay(r.date).date}</span>{r.draft && <small className="muted"> (مسودة)</small>}</div>
                    <div className="ml-what">
                      <b>{typesText(r.types)}</b>
                      {r.description && <p>{r.description}</p>}
                      <small className="muted num">
                        {r.oilNewLiters !== null && `زيت جديد ${formatAmount(r.oilNewLiters)} لتر`}
                        {r.oilUsedLiters !== null && `${r.oilNewLiters !== null ? ' · ' : ''}زيت مستعمل ${formatAmount(r.oilUsedLiters)} لتر`}
                        {(r.oilNewLiters !== null || r.oilUsedLiters !== null) && ' · '}
                        {`اشتغل ${formatAmount(r.hoursSincePrevious ?? 0)} ساعة من الصيانة اللي قبلها`}
                        {r.daysSincePrevious !== null && ` · قبل ${r.daysSincePrevious} يوم`}
                      </small>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </>
      )}
    </div>
  )
}
