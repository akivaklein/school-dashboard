import { SMTPClient } from 'https://deno.land/x/denomailer@1.6.0/mod.ts'
import type { ConsequenceDelivery } from './classroomConsequences.ts'

const schoolClock = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', dateStyle: 'medium', timeStyle: 'short',
})

// Sends the consequence alert through Gmail SMTP (port 465, TLS) using an app password.
export async function sendConsequenceEmailGmail(
  delivery: ConsequenceDelivery, user: string, appPassword: string,
): Promise<string> {
  const { id, recipients, payload } = delivery
  const client = new SMTPClient({
    connection: { hostname: 'smtp.gmail.com', port: 465, tls: true, auth: { username: user, password: appPassword } },
  })
  try {
    await client.send({
      from: `School Reminders <${user}>`,
      to: recipients,
      subject: `CONSEQUENCE - ${payload.student} reached the limit`,
      content: [
        `Student: ${payload.student}`,
        `Class: ${payload.className}`,
        `Interval ${payload.interval}`,
        `Date/time: ${schoolClock.format(new Date(payload.occurredAt))} (New York)`,
        `Interval deductions: ${payload.count}`,
        '',
        ...payload.deductions.map(entry => `- ${schoolClock.format(new Date(entry.at))} - ${entry.reason} - ${entry.staff}`),
      ].join('\n'),
    })
  } finally {
    await client.close()
  }
  return `gmail-${id}`
}
