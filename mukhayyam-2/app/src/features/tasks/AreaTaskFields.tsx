import { useMemo, useState } from 'react'
import { MapPin, Search } from 'lucide-react'
import { fold, useSubscribers, type Subscriber } from './subscribers'
import type { TaskType } from './model'

const areaNames = new Set(['القراءات', 'متابعة تحصيل'].map(fold))
export const isAreaTask = (name: string) => areaNames.has(fold(name))

/** A task targets either a subscriber or a list of areas. Both area jobs can share one task. */
export function toggleTaskType(selected: number[], id: number, types: TaskType[]): number[] {
  if (selected.includes(id)) return selected.filter(value => value !== id)
  const name = (value: number) => types.find(type => type.id === value)?.name ?? ''
  return [...selected.filter(value => isAreaTask(name(value)) === isAreaTask(name(id))), id]
}

export function subscriberAreas(subscribers: Subscriber[]): string[] {
  const areas = new Map<string, string>()
  for (const { a } of subscribers) {
    const label = a.normalize('NFKC').replace(/\s+/g, ' ').trim()
    const key = fold(label).toLowerCase()
    if (key && !areas.has(key)) areas.set(key, label)
  }
  return [...areas.values()].sort((a, b) => a.localeCompare(b, 'ar', { numeric: true }))
}

export function AreaTaskFields({ value, onChange }: { value: string[]; onChange(value: string[]): void }) {
  const subscribers = useSubscribers()
  const areas = useMemo(() => subscriberAreas(subscribers), [subscribers])
  const [search, setSearch] = useState('')
  const query = fold(search).toLowerCase()
  const shown = areas.filter(area => value.includes(area) || fold(area).toLowerCase().includes(query))

  return (
    <section className="form-card task-area-picker" aria-label="مناطق المهمة">
      <div className="task-area-header">
        <span className="form-card-title"><MapPin size={17} aria-hidden="true" /> مناطق المهمة</span>
        <small className="muted" aria-live="polite">{value.length ? `المناطق المختارة: ${value.length}` : 'اختار منطقة أو أكثر'}</small>
      </div>
      {areas.length ? <>
        <label className="task-area-search">
          <Search size={17} aria-hidden="true" />
          <input type="search" className="input" aria-label="ابحث عن منطقة" placeholder="ابحث عن منطقة…" value={search} onChange={e => setSearch(e.target.value)} />
        </label>
        <div className="task-area-options" role="group" aria-label="المناطق من قائمة الزبائن">
          {shown.map(area => (
            <label className="task-area-option" key={area}>
              <input type="checkbox" checked={value.includes(area)}
                onChange={e => onChange(e.target.checked ? [...value, area] : value.filter(item => item !== area))} />
              <span>{area}</span>
            </label>
          ))}
          {!shown.length && <p className="muted" role="status">ما في مناطق مطابقة للبحث.</p>}
        </div>
      </> : <p className="muted" role="status">المناطق بتظهر هون بعد تحميل قائمة الزبائن اللي فيها «المنطقة 2».</p>}
    </section>
  )
}
