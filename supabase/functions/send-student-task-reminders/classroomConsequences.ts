export type ConsequenceDelivery = {
  id: string
  sender: string
  recipients: string[]
  payload: {
    student: string
    className: string
    interval: number
    count: number
    occurredAt: string
    deductions: Array<{ reason: string; staff: string; at: string }>
  }
}

const schoolClock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short',
})

export async function sendConsequenceEmail(
  delivery: ConsequenceDelivery, apiKey: string, send: typeof fetch = fetch,
): Promise<string> {
  const { id, sender, recipients, payload } = delivery
  const response = await send('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': `classroom-consequence/${id}`,
    },
    signal: AbortSignal.timeout(7000),
    body: JSON.stringify({
      from: sender,
      to: recipients,
      subject: 'Classroom consequence threshold reached',
      text: [
        `Student: ${payload.student}`,
        `Class: ${payload.className}`,
        `Interval ${payload.interval}`,
        `Date/time: ${schoolClock.format(new Date(payload.occurredAt))} (New York)`,
        `Interval deductions: ${payload.count}`,
        '',
        ...payload.deductions.map(entry => `- ${schoolClock.format(new Date(entry.at))} · ${entry.reason} · ${entry.staff}`),
      ].join('\n'),
    }),
  })
  if (!response.ok) throw new Error(`Resend returned ${response.status}`)
  const result = await response.json() as { id?: string }
  if (!result.id) throw new Error('Resend did not return a delivery ID')
  return result.id
}
