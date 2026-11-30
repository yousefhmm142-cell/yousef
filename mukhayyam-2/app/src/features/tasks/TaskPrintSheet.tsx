import { describeDay, type ISODate } from '../../lib/dates'
import type { Employee } from '../../types'
import { stamp } from '../sheets/ui'
import { SignFooter } from '../sheets/signers'
import { isSharedTask, type Task, type TaskType } from './model'
import { dailyWorkColumns, dailyWorkRows } from './dailyWorkRows'

/** Printable matrix. Split exceptionally wide days so each work label has space on paper. */
export function TaskPrintSheet({ day, tasks, employees, types }: {
  day: ISODate
  tasks: Task[]
  employees: Employee[]
  types: TaskType[]
}) {
  const rows = dailyWorkRows(tasks, employees, types).filter(row => row.tasks.length)
  const columns = dailyWorkColumns(rows)
  const pages = Array.from({ length: Math.max(1, Math.ceil(columns.length / 8)) }, (_, i) => columns.slice(i * 8, i * 8 + 8))
  const blanks = Math.max(1, 8 - rows.length)
  const total = rows.reduce((sum,row)=>sum+row.tasks.length,0)
  const { weekday, date } = describeDay(day)

  return (
    <div className="print-sheet landscape tasks-print" aria-hidden="true">
      <header className="ps-head">
        <img src="/logo.webp" alt="" className="ps-logo" />
        <div className="ps-title"><b>متابعة مهام الكهربائية اليومية</b><span>مخيم (2)</span></div>
        <div className="ps-date">طُبع: <span className="num">{stamp(new Date().toISOString())}</span></div>
      </header>
      <div className="tf-meta"><span>اليوم <b>{weekday}</b></span><span>التاريخ <b className="num">{date}</b></span></div>
      {pages.map((group, index) => (
        <section className="task-print-part" key={index}>
          {pages.length > 1 && <p className="meta">أنواع العمل · {index + 1} من {pages.length} · {date}</p>}
          <table className="task-form">
            <colgroup><col style={{ width: '5%' }} /><col style={{ width: '19%' }} />
              {group.map(column=><col key={column.label}/>)}<col style={{ width: '10%' }} />
            </colgroup>
            <thead><tr><th scope="col">م</th><th scope="col">اسم الكهربائي</th>
              {group.map(column=><th scope="col" className="tf-type" key={column.label}>{column.label}</th>)}
              <th scope="col">{pages.length > 1 ? 'مجموع الأعمدة' : 'المجموع'}</th></tr></thead>
            <tbody>
              {rows.map(({ employee, groups }, i) => {
                const counts = new Map(groups.map(work=>[work.label,work.tasks.length]))
                const subtotal = group.reduce((sum, column) => sum + (counts.get(column.label) ?? 0), 0)
                return <tr key={employee.id}>
                  <td className="num">{i + 1}</td><td className="tf-name">{employee.fullName}</td>
                  {group.map(column=><td className="num tf-count" key={column.label}>{counts.get(column.label) ?? ''}</td>)}
                  <td className="num tf-count">{subtotal || ''}</td>
                </tr>
              })}
              {index === 0 && Array.from({ length: blanks }, (_, i) => (
                <tr key={i}><td className="num">{rows.length + i + 1}</td><td />{group.map(column=><td key={column.label}/>)}<td /></tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={2}>المجموع</td>
              {group.map(column=><td className="num tf-count" key={column.label}>{column.total}</td>)}
              <td className="num tf-count">{group.reduce((sum,column)=>sum+column.total,0)}</td>
            </tr></tfoot>
          </table>
        </section>
      ))}
      {pages.length > 1 && <p><b>مجموع أعمال الفنيين <span className="num">{total}</span></b></p>}
      {tasks.some(isSharedTask) && <p className="meta">المهمة المشتركة محسوبة لكل فني شارك فيها.</p>}
      <SignFooter />
    </div>
  )
}
