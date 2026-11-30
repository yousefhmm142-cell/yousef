import { expect, it } from 'vitest'
import { dailyWorkLabel } from './dailyWorkRows'
import type { Task } from './model'

it('makes vague historical labels clear without inventing a work description', () => {
  const task = { number: 10, details: 'تغيير قاطع الطبلون' } as Task
  expect(dailyWorkLabel(task, 'أعمال أخرى')).toBe('تغيير قاطع الطبلون')
  expect(dailyWorkLabel(task, 'صيانات عامة')).toBe('صيانة · تغيير قاطع الطبلون')
  expect(dailyWorkLabel({ ...task, details: '' }, 'صيانة')).toBe('صيانة · النوع غير مسجّل')
  expect(dailyWorkLabel(task, 'رفع وتنزيل قدرة')).toContain('الاتجاه غير مسجّل')
  expect(dailyWorkLabel(task, 'تنزيل قدرة')).toBe('تنزيل قدرة')
})
