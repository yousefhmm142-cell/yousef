import { describe, expect, it } from 'vitest'
import { taskMessage, smsUrl, whatsappUrl } from './message'
import { durationText, elapsedMinutes, isOverdue, type Task } from './model'

const base: Task = {
  id: 't1', number: 12, typeId: 4, assigneeId: 'e1', createdBy: null, details: 'تبديل ساعة قرب المسجد',
  subscriberName: 'أبو محمد', subscriberPhone: '0599123456', zoneId: 3, location: 'بجانب المخبز', priority: 'urgent',
  expectedMinutes: 30, status: 'sent', sentAt: '2026-10-30T08:00:00Z', seenAt: null, startedAt: null, completedAt: null,
  cancelledAt: null, completionNotes: '', cancelReason: '', linkToken: 'AbCdEfGhIjKlMnOp', createdAt: '2026-10-30T07:59:00Z',
}

describe('task order message', () => {
  it('reads like the order, ending with the finish link', () => {
    const text = taskMessage(base, { type: 'تبديل ساعة', zone: 'الرازي' }, 'https://m2.example/t/AbCdEfGhIjKlMnOp')
    expect(text).toBe(
      'مستعجل: مهمة رقم 12 · تبديل ساعة\nتبديل ساعة قرب المسجد\nالمشترك: أبو محمد · 0599123456\nالمكان: الرازي · بجانب المخبز\nالمدة المتوقعة: 30 د\n\nلما تخلص اضغط هنا:\nhttps://m2.example/t/AbCdEfGhIjKlMnOp',
    )
  })
  it('leaves out empty lines', () => {
    const text = taskMessage({ ...base, details: '', subscriberName: '', subscriberPhone: null, location: '', priority: 'normal' }, { type: 'تفتيش' }, 'L')
    expect(text).toBe('مهمة رقم 12 · تفتيش\nالمدة المتوقعة: 30 د\n\nلما تخلص اضغط هنا:\nL')
  })
  it('builds WhatsApp links with the code the person registered with, SMS with the official one', () => {
    expect(whatsappUrl('0599123456', 'أ ب')).toBe('https://wa.me/972599123456?text=%D8%A3%20%D8%A8')
    expect(whatsappUrl('0599123456', 'x', 970)).toBe('https://wa.me/970599123456?text=x')
    expect(smsUrl('0569123456', 'x')).toBe('sms:+970569123456?&body=x')
  })
})

describe('task clock', () => {
  it('runs from sending and flags lateness', () => {
    const now = new Date('2026-10-30T08:45:00Z')
    expect(elapsedMinutes(base, now)).toBe(45)
    expect(isOverdue(base, now)).toBe(true)
    expect(isOverdue({ ...base, status: 'done', completedAt: '2026-10-30T08:20:00Z' }, now)).toBe(false)
    expect(elapsedMinutes({ ...base, status: 'done', completedAt: '2026-10-30T08:20:00Z' }, now)).toBe(20)
    expect(durationText(80)).toBe('1 س 20 د')
    expect(durationText(120)).toBe('2 س')
  })
})

import { taskSms } from './message'
describe('short SMS', () => {
  const base = { id: 'x', number: 38, typeId: 1, assigneeId: 'a', createdBy: null, details: 'إعادة شبك + تركيب ساعة فحص', subscriberName: 'مروان عبد الفتاح حمدان', subscriberPhone: '0599450333', zoneId: null, location: 'أبو عمار · طبلون 15', priority: 'normal' as const, expectedMinutes: 30, status: 'new' as const, sentAt: null, seenAt: null, startedAt: null, completedAt: null, cancelledAt: null, completionNotes: '', cancelReason: '', linkToken: 't', createdAt: '' }
  it('fits one message (70 letters) with no link', () => {
    const t = taskSms(base, { type: 'فصل ووصل' })
    expect(t.length).toBeLessThanOrEqual(70)
    expect(t).toContain('مهمة 38: فصل ووصل')
    expect(t).toContain('0599450333')
    expect(t).not.toContain('http')
  })
  it('keeps the place when there is room', () => {
    expect(taskSms({ ...base, details: '', subscriberName: 'سامي', location: 'المقبرة' }, { type: 'فحص' })).toBe('مهمة 38: فحص · سامي · 0599450333 · المقبرة')
  })
})

import { taskSmsFull } from './message'
describe('full SMS from the office phone', () => {
  it('keeps the whole name and phone, short (two messages at most), without a link', () => {
    const t = { id: 'x', number: 38, typeId: 1, assigneeId: 'a', createdBy: null, details: 'إعادة شبك + تركيب ساعة فحص', subscriberName: 'مروان عبد الفتاح حمدان', subscriberPhone: '0599450333', zoneId: null, location: 'أبو عمار · طبلون 15', priority: 'normal' as const, expectedMinutes: 30, status: 'new' as const, sentAt: null, seenAt: null, startedAt: null, completedAt: null, cancelledAt: null, completionNotes: '', cancelReason: '', linkToken: 't', createdAt: '' }
    const m = taskSmsFull(t, { type: 'فصل ووصل' })
    expect(m).toContain('مروان عبد الفتاح حمدان 0599450333')
    expect(m.length).toBeLessThanOrEqual(134)
    const long = taskSmsFull({ ...t, details: 'تفصيل '.repeat(60) }, { type: 'فصل ووصل' })
    expect(long.length).toBeLessThanOrEqual(134)
    expect(long).toContain('مروان عبد الفتاح حمدان 0599450333')
    expect(long).not.toMatch(/https?:|\/t\//)
  })
})

import { taskSmsCompany } from './message'
describe('company SMS order', () => {
  it('has the full name and every detail, and no link', () => {
    const t = { ...base, subscriberName: 'مروان عبد الفتاح حمدان', details: 'تفصيل '.repeat(80), linkToken: 'tok' }
    const m = taskSmsCompany(t, { type: 'فصل ووصل', zone: 'أبو عمار' })
    expect(m).toContain('مروان عبد الفتاح حمدان')
    expect(m).toContain(t.details.trim())
    expect(m).not.toMatch(/https?:|\/t\//)
  })
})
