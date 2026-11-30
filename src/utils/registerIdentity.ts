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

export function classroomLoginEmail(identifier: string): string | null {
  const trimmed = identifier.trim()
  if (trimmed.includes('@')) return trimmed
  const normalized = trimmed.toLowerCase()
  if (!CLASSROOM_USERNAME_PATTERN.test(normalized)) return null
  return `classroom-${normalized}@yeshiva-ketana.local`
}
