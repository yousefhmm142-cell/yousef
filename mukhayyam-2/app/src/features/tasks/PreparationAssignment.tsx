import { useEffect, useState } from 'react'
import { getSupabase } from '../../data/supabase'
import { Dialog } from '../../ui/Dialog'
import { useZones } from '../distribution/repo'
import type { Task } from './model'
import { taskFromRow, useTaskTypes } from './repo'
import { GiveDialog, useTechnicians } from './TaskDialogs'

export default function PreparationAssignment({ number, onClose }: { number: number; onClose(): void }) {
  const types = useTaskTypes(), zones = useZones(), technicians = useTechnicians()
  const [task, setTask] = useState<Task | null>(null)
  const [message, setMessage] = useState('جاري التحقق من حالة المهمة…')
  useEffect(() => {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 10_000)
    let mounted = true
    async function load() {
      try {
        const sb = getSupabase()
        if (!sb || !navigator.onLine) throw new Error('offline')
        const result = await sb.from('tasks').select('*').eq('number', number).abortSignal(controller.signal).maybeSingle()
        if (result.error) throw result.error
        if (!mounted) return
        if (result.data?.status === 'new' && result.data.assignee_id === null) {
          setTask(taskFromRow(result.data as Parameters<typeof taskFromRow>[0]))
        } else setMessage('المهمة لم تعد بانتظار فني. افتح الجرس لتشوف آخر حالة.')
      } catch {
        if (mounted) setMessage('تعذّر التحقق من المهمة. اتصل بالإنترنت وحاول مرة ثانية.')
      } finally { window.clearTimeout(timeout) }
    }
    void load()
    return () => { mounted = false; controller.abort(); window.clearTimeout(timeout) }
  }, [number])
  if (!task) return <Dialog open onClose={onClose} title={`مهمة #${number}`}><p role="status">{message}</p></Dialog>
  return <GiveDialog task={task} technicians={technicians} typeName={id => types?.find(t => t.id === id)?.name ?? 'مهمة'}
    zoneName={id => zones?.find(z => z.id === id)?.name ?? null} fromPreparation onClose={onClose} />
}
