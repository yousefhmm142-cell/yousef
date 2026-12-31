import { describeDay, isoNoon, type ISODate } from '../../lib/dates'
import { formatWeekday } from '../../lib/format'
import type { Employee } from '../../types'
import { InOut } from './InOut'
import { leaveLabel, statusLabel, type DayResult, type Schedule, type weekTotals } from './rules'

export interface WeekRow {
  e: Employee
  /** One result per column, in the same order as the days. */
  results: DayResult[]
  totals: ReturnType<typeof weekTotals>
}

/** The paper attendance table: names down, days across, arrival and leaving in each box. */
export function WeekTable({ days, rows, scheduleOf }: { days: ISODate[]; rows: WeekRow[]; scheduleOf(e: Employee): Schedule | undefined }) {
  return (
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
            <td className="ap-name">{e.fullName}<br /><small>{[e.jobTitle, scheduleOf(e)?.name].filter(Boolean).join(' · ')}</small></td>
            {results.map((d) => (
              <td key={d.date} className="num">
                {d.inAt ? <InOut inAt={d.inAt} outAt={d.outAt} /> : d.status === 'future' ? '' : d.status === 'leave' && d.leave ? <>{leaveLabel[d.leave.type]}{d.leave.notes && <small className="ap-why">{d.leave.notes}</small>}</> : statusLabel[d.status]}
              </td>
            ))}
            <td className="num">{totals.present}</td>
            <td className="num">{totals.absent}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
