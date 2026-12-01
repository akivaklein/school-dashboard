export function registerAccountEmail(displayName: string): string {
  const slug = String(displayName || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')

  return `register-${slug || 'account'}@yeshiva-ketana.local`
}

// Mirrors the create-classroom-user username rule in supabase/functions/manage-dashboard-user.
export const CLASSROOM_USERNAME_PATTERN = /^[a-z0-9][a-z0-9_-]{2,39}$/

export function normalizeClassroomUsername(input: string): string | null {
  const username = input.trim().toLowerCase().replace(/[ \t]+/g, '-')
  return CLASSROOM_USERNAME_PATTERN.test(username) ? username : null
}

export function classroomUsernameFromEmail(email: string): string | null {
  const match = /^classroom-([a-z0-9][a-z0-9_-]{2,39})@yeshiva-ketana\.local$/i.exec(email)
  return match?.[1].toLowerCase() ?? null
}

export function classroomLoginEmail(identifier: string): string | null {
  const trimmed = identifier.trim()
  if (trimmed.includes('@')) return /^[^\s@]+@[^\s@]+$/.test(trimmed) ? trimmed : null
  const username = normalizeClassroomUsername(trimmed)
  return username ? `classroom-${username}@yeshiva-ketana.local` : null
}
