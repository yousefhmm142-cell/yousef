import { describeDay, type ISODate } from '../../lib/dates'
import type { Employee } from '../../types'
import { stamp } from '../sheets/ui'
import { SignFooter } from '../sheets/signers'
import type { Task, TaskType } from './model'
import { dailyWorkRows } from './dailyWorkRows'

/** Printable daily statement, with short rows for handwriting after the recorded work. */
export function TaskPrintSheet({ day, tasks, employees, types }: {
  day: ISODate
  tasks: Task[]
  employees: Employee[]
  types: TaskType[]
}) {
  const rows = dailyWorkRows(tasks, employees, types).filter(row => row.tasks.length)
  const blanks = Math.max(1, 8 - rows.length)
  const { weekday, date } = describeDay(day)
  return (
    <div className="print-sheet landscape tasks-print" aria-hidden="true">
      <header className="ps-head">
        <img src="/logo.webp" alt="" className="ps-logo" />
        <div className="ps-title"><b>متابعة مهام الكهربائية اليومية</b><span>مخيم (2)</span></div>
        <div className="ps-date">طُبع: <span className="num">{stamp(new Date().toISOString())}</span></div>
      </header>
      <div className="tf-meta">
        <span>اليوم: <b>{weekday}</b></span>
        <span>التاريخ: <b className="num">{date}</b></span>
      </div>
      <table className="task-form">
        <colgroup><col style={{ width: '5%' }} /><col style={{ width: '23%' }} /><col /><col style={{ width: '10%' }} /></colgroup>
        <thead><tr><th scope="col">م</th><th scope="col">اسم الكهربائي</th><th scope="col">العمل المنجز</th><th scope="col">المجموع</th></tr></thead>
        <tbody>
          {rows.map(({ employee, groups, tasks }, i) => (
            <tr key={employee.id}>
              <td className="num">{i + 1}</td><td className="tf-name">{employee.fullName}</td>
              <td className="tf-work">{groups.map(({ label, tasks })=><span key={label}>{label} <b className="num">({tasks.length})</b></span>)}</td>
              <td className="num tf-count">{tasks.length}</td>
            </tr>
          ))}
          {Array.from({ length: blanks }, (_, i) => (
            <tr key={i}><td className="num">{rows.length + i + 1}</td><td /><td /><td /></tr>
          ))}
        </tbody>
        <tfoot><tr><td colSpan={3}>مجموع أعمال الفنيين</td><td className="num tf-count">{rows.reduce((total,row)=>total+row.tasks.length,0)}</td></tr></tfoot>
      </table>
      {tasks.some(task => (task.assigneeIds?.length ?? 0) > 1) && <p className="meta">المهمة المشتركة محسوبة لكل فني شارك فيها.</p>}
      <SignFooter />
    </div>
  )
}
