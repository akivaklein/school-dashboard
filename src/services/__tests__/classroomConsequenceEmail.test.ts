import { expect, it, vi } from 'vitest'
import { sendConsequenceEmail, type ConsequenceDelivery } from '../../../supabase/functions/send-student-task-reminders/classroomConsequences'

it('retries the same Resend payload and uses a new delivery key for Interval 2', async () => {
  const received = new Map<string, string>()
  const send = vi.fn<typeof fetch>().mockImplementation(async (_url, options) => {
    const key = new Headers(options?.headers).get('Idempotency-Key')!
    const body = String(options?.body)
    if (received.has(key)) expect(body).toBe(received.get(key))
    received.set(key, body)
    return Response.json({ id: key })
  })
  const first: ConsequenceDelivery = {
    id: 'test-one', sender: 'test@example.test', recipients: ['head-staff@example.test'],
    payload: {
      student: 'TEST Student', className: 'TEST Class', interval: 1, count: 6,
      occurredAt: '2026-12-01T18:00:00Z',
      deductions: Array.from({ length: 6 }, () => ({
        reason: 'Off-task behavior', staff: 'TEST Rebbe', at: '2026-12-01T18:00:00Z',
      })),
    },
  }
  expect(await sendConsequenceEmail(first, 'fixture-key', send)).toBe('classroom-consequence/test-one')
  await sendConsequenceEmail(first, 'fixture-key', send)
  expect(received.size).toBe(1)
  const body = JSON.parse(received.get('classroom-consequence/test-one')!)
  expect(body.to).toEqual(first.recipients)
  expect(body.text).toMatch(/TEST Student[\s\S]*TEST Class[\s\S]*Interval 1[\s\S]*Interval deductions: 6[\s\S]*Off-task behavior · TEST Rebbe/)
  await sendConsequenceEmail({ ...first, id: 'test-two', payload: { ...first.payload, interval: 2 } }, 'fixture-key', send)
  expect(received.size).toBe(2)
})
