import type { Employee } from '../../types'
import { taskAssignees, type Task, type TaskType } from './model'

/** Show the recorded description when the old category concealed the nature of the work. */
export function dailyWorkLabel(task: Task, typeName: string): string {
  const name = typeName.trim()
  const detail = task.details.trim()
  const generic = /^(?:صيانة|صيانات عامة|أعمال أخرى|عمل غير محدد)$/
  if (generic.test(name) || !name) {
    if (detail && !generic.test(detail)) return /^(صيانة|صيانات عامة)$/.test(name) && !detail.startsWith('صيانة') && task.number > 0 && !task.completedWork
      ? `صيانة · ${detail}` : detail
    return /^(صيانة|صيانات عامة)$/.test(name) ? 'صيانة · النوع غير مسجّل' : 'وصف العمل غير مسجّل'
  }
  if (name === 'رفع وتنزيل قدرة') return 'رفع أو تنزيل قدرة · الاتجاه غير مسجّل'
  return name
}

export function dailyWorkRows(tasks: Task[], employees: Employee[], types: TaskType[]) {
  const names = new Map(types.map(type => [type.id, type.name]))
  const byTechnician = new Map<string, Map<string, Task[]>>()
  for (const task of tasks) {
    const label = dailyWorkLabel(task, names.get(task.typeId) ?? '')
    for (const id of taskAssignees(task)) {
      let groups = byTechnician.get(id)
      if (!groups) byTechnician.set(id, groups = new Map())
      const group = groups.get(label)
      if (group) group.push(task)
      else groups.set(label, [task])
    }
  }
  return employees
    .filter(employee => employee.role === 'technician' && (employee.isActive || byTechnician.has(employee.id)))
    .sort((a,b) => a.fullName.localeCompare(b.fullName,'ar'))
    .map(employee => {
      const groups = [...(byTechnician.get(employee.id) ?? [])]
        .sort(([a],[b]) => a.localeCompare(b,'ar'))
        .map(([label,tasks]) => ({label,tasks}))
      return { employee, groups, tasks: groups.flatMap(group => group.tasks) }
    })
}

export function dailyWorkColumns(rows: ReturnType<typeof dailyWorkRows>) {
  const totals = new Map<string, number>()
  for (const row of rows) {
    for (const group of row.groups) totals.set(group.label, (totals.get(group.label) ?? 0) + group.tasks.length)
  }
  return [...totals].sort(([a, ac], [b, bc]) => bc - ac || a.localeCompare(b, 'ar'))
    .map(([label, total]) => ({ label, total }))
}
