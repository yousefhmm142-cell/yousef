import { Skeleton } from '../../ui/fx/Skeleton'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowLeft, ArrowRight, Check, CircleAlert, Pencil, Droplet, Gauge, Plus, Send, WifiOff, Wrench, Zap } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useEmployee } from '../../auth/AuthProvider'
import { serverNow } from '../../lib/clock'
import { dayName, describeDay, isISODate, todayISO, type ISODate } from '../../lib/dates'
import { formatAmount } from '../../lib/numbers'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { useOnline } from '../../lib/useOnline'
import { advanceOnEnter } from '../../ui/form'
import { Button } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { hasBandValues } from '../sheets/loads'
import { BackButton, DayJump, DoPreviousFirst, RefusedBanner, SaveBadge, SentHeader, Stepper, UnsentBanner } from '../sheets/ui'
import { useDraft } from '../sheets/useDraft'
import { useConfirm } from '../../ui/Confirm'
import { statusInfo } from '../sheets/workflow'
import { isManagerRole } from '../../types'
import { FuelStep, MaintenanceStep, MissingList, NotesField, RunsStep } from './EntrySteps'
import { applyAutoFigures, isEditableStatus, mergeReport, missingItems, newReport, overdrawnFuel, reconcileReport, reportTotals, type FuelType, type Generator, type SiteReport } from './model'
import { useLiveSheets } from '../../data/sync'
import { lastReportBefore, readReport, saveDraft, submitReport, useFuelTypes, useGenerators, useMissingBefore, useReport, useUnsentBefore } from './repo'
import { ReportView, useReportContext } from './ReportView'
import { GeneratorDialog } from './GeneratorDialog'

const STEPS = [
  { key: 'fuel', label: 'المحروقات', icon: Droplet },
  { key: 'runs', label: 'التشغيل', icon: Zap },
  { key: 'maintenance', label: 'الصيانات', icon: Wrench },
  { key: 'send', label: 'الإرسال', icon: Send },
] as const

/** The site operator's report for one day: today by default, or /entry/:date. */
export function EntryPage() {
  const params = useParams()
  const today = todayISO()
  const date: ISODate = isISODate(params.date) ? params.date : today
  const employee = useEmployee()
  const stored = useReport(date)
  const fuelTypes = useFuelTypes()
  const generators = useGenerators()
  const previous = useLiveQuery(() => lastReportBefore(date), [date])
  const missingBefore = useMissingBefore(date)
  useDocumentTitle(date === today ? 'تقرير اليوم' : `تقرير ${dayName(date, today)}`)

  if (date > today) {
    return <div className="empty"><h3>لا يمكن تعبئة يوم لم يأتِ بعد</h3><Link to={`/entry/${today}`} className="btn">تقرير اليوم</Link></div>
  }
  if (stored === undefined || !fuelTypes || !generators || previous === undefined || missingBefore === undefined) {
    return <Skeleton kind="list" />
  }
  // A sent report is closed for the site, but the manager can still correct it.
  if (stored && !isEditableStatus(stored.status) && !isManagerRole(employee.role)) return <SentReport report={stored} />
  // The site goes in order: the day before must be sent first (the manager can open any day).
  if (!isManagerRole(employee.role) && missingBefore && (!stored || stored.status === 'draft')) {
    return <DoPreviousFirst missing={missingBefore} noun="التقرير" hrefFor={(d) => `/entry/${d}`} />
  }
  if (fuelTypes.length === 0 || generators.length === 0) {
    return (
      <NoGeneratorsYet generators={generators} />
    )
  }
  return <EntryForm key={date} date={date} initial={stored} fuelTypes={fuelTypes} generators={generators} previous={previous} />
}

function NoGeneratorsYet({ generators }: { generators: Generator[] }) {
  const [adding, setAdding] = useState(false)
  return (
    <div className="empty card">
      <h3>لا مولدات بعد</h3>
      <p>أضف مولدات الموقع مرة واحدة، ثم تظهر هنا كل يوم.</p>
      <Button variant="primary" icon={<Plus size={17} />} onClick={() => setAdding(true)}>إضافة مولد</Button>
      {adding && <GeneratorDialog generator={null} others={generators} onClose={() => setAdding(false)} />}
    </div>
  )
}

function EntryForm({ date, initial, fuelTypes, generators, previous }: {
  date: ISODate
  initial: SiteReport | null
  fuelTypes: FuelType[]
  generators: Generator[]
  previous: SiteReport | null
}) {
  const employee = useEmployee()
  const online = useOnline()
  const toast = useToast()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const stepIndex = params.get('step')==='loads' ? STEPS.length-1 : Math.max(0, STEPS.findIndex((s) => s.key === params.get('step')))
  const editingSent = !!initial && !isEditableStatus(initial.status)
  const { doc: report, update: rawUpdate, flush, saveState, latest } = useDraft<SiteReport>(
    () =>
      applyAutoFigures(
        initial
          ? initial.status === 'draft' ? reconcileReport(initial, fuelTypes, generators) : structuredClone(initial)
          : newReport(date, fuelTypes, generators, employee.id, previous, serverNow().toISOString()),
        previous,
      ),
    (doc, seen) => saveDraft(doc, editingSent, seen),
    !!initial,
    { stored: initial, read: async () => await readReport(date), join: mergeReport },
  )
  // Someone else may be filling the same day (the manager, a second phone): bring it in as it arrives.
  useLiveSheets(true)
  // Every change also refreshes the worked-out figures (totals, remaining, running hours).
  const update: typeof rawUpdate = (change) =>
    rawUpdate((r) => {
      change(r)
      applyAutoFigures(r, previous)
    })
  // A generator (or fuel type) added while this report is open joins it at once.
  useEffect(() => {
    if (!isEditableStatus(latest.current.status)) return
    if (reconcileReport(latest.current, fuelTypes, generators) === latest.current) return
    update((r) => {
      const next = reconcileReport(r, fuelTypes, generators)
      r.fuel = next.fuel
      r.generators = next.generators
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fuelTypes, generators])
  const confirm = useConfirm()
  const [sending, setSending] = useState(false)
  const unsent = useUnsentBefore(date)

  const goTo = (i: number) => {
    setParams(i === 0 ? {} : { step: STEPS[i]!.key })
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const fuelName = (id: number) => fuelTypes.find((f) => f.id === id)?.name ?? 'وقود'
  const genName = (id: number) => generators.find((g) => g.id === id)?.name ?? 'مولد'
  const missingIn = (part: Partial<SiteReport>) => missingItems({ ...report, fuel: [], generators: [], maintenance: [], ...part }, fuelName, genName)
  const missing = [
    ...missingIn({ fuel: report.fuel }).map((text) => ({ text, step: 0 })),
    ...missingIn({ generators: report.generators }).map((text) => ({ text, step: 1 })),
    ...missingIn({ maintenance: report.maintenance }).map((text) => ({ text, step: 2 })),
  ]

  async function finishEdit() {
    await flush()
    toast('حُفظت التعديلات')
    navigate(`/generation/${date}`)
  }

  const overdrawn = overdrawnFuel(report).map((f) => `${fuelName(f.fuelTypeId)}: المتبقي أكبر من المجموع`)

  async function send() {
    if (overdrawn.length) {
      toast(`${overdrawn[0]}. صلّح الرقم أو اكتب الكمية الواردة قبل الإرسال.`, 'danger')
      goTo(0)
      return
    }
    const yes = await confirm({
      title: 'إغلاق اليوم وإرسال التقرير؟',
      message: missing.length ? `في ${missing.length} حقول فارغة. بعد الإرسال يصل التقرير للمدير ولا تقدر تعدّله.` : 'بعد الإرسال يصل التقرير للمدير ولا تقدر تعدّله.',
      confirmLabel: 'إغلاق وإرسال',
    })
    if (!yes) return
    setSending(true)
    try {
      await flush()
      await submitReport(latest.current, employee, !online)
      toast(online ? 'أُغلق التقرير ووصل للمدير' : 'أُغلق التقرير، ويصل للمدير عند عودة الاتصال')
    } catch {
      toast('تعذّر الإرسال. حاول مرة أخرى.', 'danger')
      setSending(false)
    }
  }

  const { weekday, date: longDate } = describeDay(date)
  const totals = reportTotals(report)
  const step = STEPS[stepIndex]!

  return (
    <div className="entry">
      {editingSent && (
        <div className="banner" role="status">
          <Pencil size={18} />
          <p>تعدّل تقريراً أُرسل من الموقع<span>كل تغيير يُحفظ ويظهر في التقرير مباشرة. حالته ({statusInfo[report.status].label}) لا تتغير.</span></p>
        </div>
      )}
      {isManagerRole(employee.role) && <BackButton fallback={`/generation/${date}`} />}
      <RefusedBanner kind="generation" date={date} />
      {overdrawn.length > 0 && (
        <div className="banner danger" role="alert">
          <CircleAlert size={18} />
          <p>{overdrawn.join('، ')}<span>راجع الرصيد المتبقي، أو اكتب «الكمية الواردة» إذا وصل سولار.</span></p>
        </div>
      )}
      <header className="entry-head">
        <div>
          <h1>{date === todayISO() ? 'تقرير اليوم' : `تقرير ${dayName(date)}`}</h1>
          <p className="muted">{weekday} · <span className="num">{longDate}</span></p>
        </div>
        <SaveBadge state={saveState} online={online} />
      </header>
      {isManagerRole(employee.role) && <DayJump date={date} hrefFor={(d) => `/entry/${d}`} />}

      {report.status === 'returned' && (
        <div className="banner danger" role="alert">
          <CircleAlert size={18} />
          <p>أعاد المدير فتح اليوم<span>{report.returnedReason}</span></p>
        </div>
      )}
      {date === todayISO() && <UnsentBanner sheets={unsent ?? []} hrefFor={(d) => `/entry/${d}`} title="تقارير لم تُرسل بعد" />}

      <Stepper
        label="خطوات التقرير"
        current={stepIndex}
        onSelect={goTo}
        items={STEPS.map((s, i) => ({ ...s, done: i < STEPS.length-1 && !missing.some((m) => m.step === i) }))}
      />

      <div className="entry-body" onKeyDown={advanceOnEnter}>
        {step.key === 'fuel' && <FuelStep report={report} fuelTypes={fuelTypes} previous={previous} update={update} />}
        {step.key === 'runs' && <RunsStep report={report} generators={generators} update={update} />}
        {step.key === 'maintenance' && <MaintenanceStep report={report} generators={generators} update={update} />}
        {step.key === 'send' && (
          <>
            <NotesField report={report} update={update} />
            <section className="card summary">
              <div className="summary-row"><Droplet size={17} /><span>المحروقات</span><b className="num">استهلاك {formatAmount(totals.consumption)} · متبقي {formatAmount(totals.remaining)} لتر</b></div>
              <div className="summary-row"><Zap size={17} /><span>التشغيل</span><b className="num">{totals.generatorsRan} مولدات · {formatAmount(totals.runHours)} ساعة</b></div>
              <div className="summary-row"><Gauge size={17} /><span>الأحمال من كشف التوزيع</span><b className="num">{report.generators.filter((g) => g.didRun && hasBandValues(g.bandLoads)).length} من {totals.generatorsRan} مولدات معبّأة</b></div>
              <div className="summary-row"><Wrench size={17} /><span>الصيانات</span><b className="num">{report.maintenance.length ? `${report.maintenance.length} عملية` : 'لا شيء'}</b></div>
            </section>
            <MissingList items={missing} onJump={goTo} />
            {!online && <OfflineSendNote />}
          </>
        )}
      </div>

      <div className="foot-fade" aria-hidden="true" />
      <footer className="entry-foot glass">
        {stepIndex > 0 && (
          <Button icon={<ArrowRight size={18} />} onClick={() => goTo(stepIndex - 1)} aria-label="الخطوة السابقة">
            <span className="hide-sm">السابق</span>
          </Button>
        )}
        {step.key !== 'send' ? (
          <Button variant="primary" size="lg" block onClick={() => goTo(stepIndex + 1)}>
            التالي: {STEPS[stepIndex + 1]!.label}
            <ArrowLeft size={18} />
          </Button>
        ) : editingSent ? (
          <Button variant="primary" size="lg" block icon={<Check size={18} />} onClick={() => void finishEdit()}>
            حفظ التعديلات والعودة للتقرير
          </Button>
        ) : (
          <Button variant="primary" size="lg" block busy={sending} icon={<Send size={18} />} onClick={() => void send()}>
            إغلاق اليوم وإرسال
          </Button>
        )}
      </footer>
    </div>
  )
}

export function OfflineSendNote() {
  return (
    <div className="banner">
      <WifiOff size={18} />
      <p>لا يوجد اتصال الآن<span>اضغط «إغلاق اليوم» كالمعتاد؛ يُحفظ على جوالك ويصل للمدير وحده عند عودة الاتصال.</span></p>
    </div>
  )
}

/** After sending: what was sent, and whether the manager approved it. */
function SentReport({ report }: { report: SiteReport }) {
  const ctx = useReportContext(report)
  const unsent = useUnsentBefore(report.reportDate)
  return (
    <div className="entry">
      <SentHeader sheet={report} date={report.reportDate} noun="التقرير" />
      {report.reportDate === todayISO() && <UnsentBanner sheets={unsent ?? []} hrefFor={(d) => `/entry/${d}`} title="تقارير لم تُرسل بعد" />}
      {ctx.ready ? <ReportView report={report} ctx={ctx} /> : <Skeleton kind="list" />}
    </div>
  )
}
