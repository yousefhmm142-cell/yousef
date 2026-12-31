import { describeDay, isoNoon, todayISO, type ISODate } from '../../lib/dates'
import { formatWeekday } from '../../lib/format'
import type { Employee } from '../../types'
import { InOut } from './InOut'
import { dayLabel, groupHeading, type DayResult, type Schedule, type SheetGroup, type weekTotals } from './rules'

export interface WeekRow {
  e: Employee
  /** One result per column, in the same order as the days. */
  results: DayResult[]
  totals: ReturnType<typeof weekTotals>
}

export interface SheetTable {
  g: SheetGroup
  days: ISODate[]
  rows: WeekRow[]
}

/** The name alone, or with the job title when it does not itself name a group. */
const jobOf = (e: Employee) => (e.jobTitle && !/توليد|بطالة/.test(e.jobTitle) ? e.jobTitle : '')

/** The paper attendance table: names down, days across, arrival and leaving in each box. */
export function WeekTable({ g, days, rows, scheduleOf }: SheetTable & { scheduleOf(e: Employee): Schedule | undefined }) {
  return (
    <>
    {groupHeading[g] && <h2 className="att-group">{groupHeading[g]}</h2>}
    <table className="att-print">
      <colgroup>
        <col style={{ width: '3%' }} />
        <col style={{ width: '18%' }} />
        {days.map((d) => <col key={d} style={{ width: `${69 / days.length}%` }} />)}
        <col style={{ width: '5%' }} />
        <col style={{ width: '5%' }} />
      </colgroup>
      <thead>
        <tr>
          <th>م</th>
          <th>الموظف</th>
          {days.map((d) => <th key={d}>{formatWeekday(isoNoon(d))}<br /><span className="num">{describeDay(d).date.replace(/ \d{4}$/, '')}</span></th>)}
          <th>حضور</th>
          <th>غياب</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ e, results, totals }, n) => (
          <tr key={e.id}>
            <td className="num">{n + 1}</td>
            <td className="ap-name">{e.fullName}{jobOf(e) && <small>{jobOf(e)}</small>}</td>
            {results.map((d) => (
              <td key={d.date} className="num">
                {d.inAt ? <InOut inAt={d.inAt} outAt={d.outAt} /> : <>{dayLabel(d, scheduleOf(e)?.workDays) || (d.date < todayISO() ? '—' : '')}{d.status === 'leave' && d.leave?.notes && <small className="ap-why">{d.leave.notes}</small>}</>}
              </td>
            ))}
            <td className="num">{totals.present}</td>
            <td className="num">{totals.absent}</td>
          </tr>
        ))}
      </tbody>
    </table>
    </>
  )
}
