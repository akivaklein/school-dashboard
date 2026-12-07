// Practice boys are fake students used by admins to try the classroom screen.
// They are named "Practice ..." and are kept out of real dashboard numbers.
export function isPracticeStudent(student: { name?: unknown } | null | undefined): boolean {
  return /^\s*(practice|test)\b/i.test(String(student?.name || ''))
}
