import { describe, expect, it } from 'vitest'
import { sharedName } from './sheetPdf'

describe('sharedName', () => {
  it('gives a shared file a Latin name that keeps the period', () => {
    expect(sharedName('كشف الحضور 2026-12-15 - 2026-12-31.pdf')).toBe('Attendance 2026-12-15 to 2026-12-31.pdf')
  })
  it('dates an Arabic name that has no date, and leaves a Latin one alone', () => {
    expect(sharedName('كشف التوزيع.pdf', '2026-12-31')).toBe('AF-Mukhayyam2 2026-12-31.pdf')
    expect(sharedName('report.pdf')).toBe('report.pdf')
  })
})
