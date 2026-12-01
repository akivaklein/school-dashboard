import { describe, expect, it } from 'vitest'
import { classroomLoginEmail, classroomUsernameFromEmail, normalizeClassroomUsername } from '../registerIdentity'

describe('classroomLoginEmail', () => {
  it('maps a bare teacher/rebbe username to its classroom auth email', () => {
    expect(classroomLoginEmail('moshe')).toBe('classroom-moshe@yeshiva-ketana.local')
    expect(classroomLoginEmail('rebbe_cohen-3')).toBe('classroom-rebbe_cohen-3@yeshiva-ketana.local')
  })

  it('resolves deterministically regardless of casing and surrounding whitespace', () => {
    expect(classroomLoginEmail('  Moshe ')).toBe(classroomLoginEmail('moshe'))
  })

  it('uses the same username at creation and sign-in and preserves old identities', () => {
    expect(normalizeClassroomUsername('  Moshe  Cohen  ')).toBe('moshe-cohen')
    expect(classroomLoginEmail('MOSHE Cohen')).toBe(classroomLoginEmail('moshe-cohen'))
    expect(classroomLoginEmail('moshe_cohen')).not.toBe(classroomLoginEmail('moshe-cohen'))
    expect(classroomUsernameFromEmail('classroom-moshe-cohen@yeshiva-ketana.local')).toBe('moshe-cohen')
    expect(classroomUsernameFromEmail('moshe@example.com')).toBeNull()
  })

  it('passes full email logins through unchanged apart from surrounding whitespace', () => {
    expect(classroomLoginEmail('Admin@YeshivaKetana.org ')).toBe('Admin@YeshivaKetana.org')
    expect(classroomLoginEmail('classroom-moshe@yeshiva-ketana.local')).toBe('classroom-moshe@yeshiva-ketana.local')
  })

  it('rejects invalid bare usernames instead of fabricating an email', () => {
    for (const invalid of ['', '  ', 'ab', 'moshe/cohen', 'two@different@domains', '-moshe', 'moshe!', 'a'.repeat(41)]) {
      expect(classroomLoginEmail(invalid)).toBeNull()
    }
  })

  it('never lets a bare username resolve outside the classroom namespace', () => {
    // Matches the server-side rule in manage-dashboard-user, so every accepted
    // username maps 1:1 onto exactly one classroom-* local account.
    expect(classroomLoginEmail('register-1')).toBe('classroom-register-1@yeshiva-ketana.local')
    expect(classroomLoginEmail('admin')).toBe('classroom-admin@yeshiva-ketana.local')
  })
})
