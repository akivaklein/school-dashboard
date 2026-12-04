import { describe, expect, it } from 'vitest'
import {
  buildClassroomAttendanceFields,
  buildClassroomSessionKey,
  buildLateToClassFields,
  buildStudentLookup,
  buildTeachingModeWriteFailureMessage,
  didTeachingModeWriteSucceed,
  getClassroomAttendanceStatus,
  getTeachingClassRoster,
  getTeachingGradeRoster,
  resolveCanonicalStudent,
  summarizeTeachingModeWriteResults,
} from '../teachingModeUtils'
import { applyStudentClassAssignments } from '../dashboardData'

describe('buildLateToClassFields', () => {
  it('marks school attendance as late when a student arrives late to class from an absent state', () => {
    const result = buildLateToClassFields(
      {
        id: 7,
        dailyStatus: 'absent',
        status: 'absent',
        classLog: [],
      },
      {
        timeStr: '10:42',
        actingStaffName: 'Teacher A',
        note: 'Came late — was with Rabbi',
        staffId: null,
      },
    )

    expect(result.dailyStatus).toBe('late')
    expect(result.status).toBe('present')
    expect(result.lateDetails?.reason).toBe('late-to-class')
    expect(result.classLog).toHaveLength(1)
  })
})

describe('teaching mode write result helpers', () => {
  it('treats only explicit false as failed persistence', () => {
    expect(didTeachingModeWriteSucceed(true)).toBe(true)
    expect(didTeachingModeWriteSucceed(undefined)).toBe(true)
    expect(didTeachingModeWriteSucceed(null)).toBe(true)
    expect(didTeachingModeWriteSucceed(false)).toBe(false)
  })

  it('summarizes failed write counts for bulk actions', () => {
    const summary = summarizeTeachingModeWriteResults([true, false, undefined, false])
    expect(summary).toEqual({
      total: 4,
      failedCount: 2,
      allSucceeded: false,
    })
  })

  it('builds a clear user-facing failure summary message', () => {
    const message = buildTeachingModeWriteFailureMessage({ total: 6, failedCount: 2 })
    expect(message).toBe('Saved 4 of 6. 2 actions failed to persist.')
  })
})

describe('Teaching Mode authoritative roster and classroom attendance', () => {
  const classes = [
    { id: 'yk-a', grade: '8th Grade' },
    { id: 'yk-b', grade: '7th Grade' },
  ]
  const assignments = Object.fromEntries([
    ...Array.from({ length: 8 }, (_, index) => [index + 1, { classId: 'yk-b', divisionKey: 'yeshiva_ketana' }]),
    [9, { classId: 'yk-a', divisionKey: 'yeshiva_ketana' }],
  ])
  const schoolStudents = applyStudentClassAssignments(
    Array.from({ length: 9 }, (_, index) => ({ id: index + 1, name: `Student ${index + 1}`, is_active: true })),
    assignments,
  )

  it('expands five authorized 7th-grade students to the full eight-student assigned roster', () => {
    expect(getTeachingGradeRoster({
      schoolStudents,
      authorizedStudents: schoolStudents.slice(0, 5),
      selectedGrade: '7th Grade',
      classes,
    }).map(student => student.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])

    const movedToEighth = applyStudentClassAssignments(schoolStudents, { ...assignments, 8: { classId: 'yk-a', divisionKey: 'yeshiva_ketana' } })
    expect(getTeachingGradeRoster({
      schoolStudents: movedToEighth,
      authorizedStudents: movedToEighth.slice(0, 5),
      selectedGrade: '7th Grade',
      classes,
    }).map(student => student.id)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })

  it('expands an authorized class without duplicates and excludes archived students', () => {
    const archived = { ...schoolStudents[0], id: 10, is_active: false }
    expect(getTeachingClassRoster({
      schoolStudents: [...schoolStudents, schoolStudents[0], archived],
      authorizedStudents: schoolStudents.slice(0, 5),
      selectedClass: 'yk-b',
    }).map(student => student.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('does not infer classroom presence from daily school attendance', () => {
    const sessionKey = buildClassroomSessionKey({ date: new Date('2026-09-24T10:00:00'), scopeType: 'grade', scopeValue: '7th Grade', periodId: 2 })
    const schoolPresent = { id: 1, dailyStatus: 'present', status: 'present', classLog: [] }
    expect(getClassroomAttendanceStatus(schoolPresent, sessionKey)).toBe('unmarked')

    const fields = buildClassroomAttendanceFields(schoolPresent, { sessionKey, status: 'present', actingStaffName: 'Rabbi Cohen', recordedAt: '2026-09-24T10:00:00.000Z' })
    expect(fields).not.toHaveProperty('dailyStatus')
    expect(fields).not.toHaveProperty('status')
    expect(fields).not.toHaveProperty('lateDetails')
    expect(fields).not.toHaveProperty('departureDetails')
    const classroomPresent = { ...schoolPresent, ...fields }
    expect(getClassroomAttendanceStatus(classroomPresent, sessionKey)).toBe('present')
    expect(classroomPresent.dailyStatus).toBe('present')
    expect(classroomPresent.status).toBe('present')
    expect(getClassroomAttendanceStatus(classroomPresent, `${sessionKey}:other`)).toBe('unmarked')

    const cleared = { ...classroomPresent, ...buildClassroomAttendanceFields(classroomPresent, { sessionKey, status: 'unmarked', actingStaffName: 'Rabbi Cohen', recordedAt: '2026-09-24T10:05:00.000Z' }) }
    expect(getClassroomAttendanceStatus(cleared, sessionKey)).toBe('unmarked')
  })

  it('never resolves as in-class once the student is no longer in school, without erasing classroom history', () => {
    const sessionKey = buildClassroomSessionKey({ date: new Date('2026-09-24T10:00:00'), scopeType: 'entire', scopeValue: 'all', periodId: null })

    // 1) Present for school day
    const presentForSchoolDay = { id: 1, dailyStatus: 'present', status: 'present', classLog: [] }

    // 2) Marked In Class in Teaching Mode
    const markedInClass = {
      ...presentForSchoolDay,
      ...buildClassroomAttendanceFields(presentForSchoolDay, { sessionKey, status: 'present', actingStaffName: 'Rabbi Cohen', recordedAt: '2026-09-24T10:01:00.000Z' }),
    }
    expect(getClassroomAttendanceStatus(markedInClass, sessionKey)).toBe('present')

    // 3) School-day status later changes to Not Arrived (e.g. an attendance correction), classLog untouched
    const nowNotArrived = { ...markedInClass, dailyStatus: 'not-arrived', status: 'not-arrived' }

    // 4) Must resolve as unmarked/gray, and the stale classroom-attendance "present" entry remains in history
    expect(getClassroomAttendanceStatus(nowNotArrived, sessionKey)).toBe('unmarked')
    expect(nowNotArrived.classLog.some(entry => entry.type === 'classroom-attendance' && entry.classroomStatus === 'present')).toBe(true)
  })

  it('never resolves as in-class for absent or left-early students', () => {
    const sessionKey = buildClassroomSessionKey({ date: new Date('2026-09-24T10:00:00'), scopeType: 'entire', scopeValue: 'all', periodId: null })
    const inClassEntry = buildClassroomAttendanceFields({ id: 1, classLog: [] }, { sessionKey, status: 'present', actingStaffName: 'Rabbi Cohen', recordedAt: '2026-09-24T10:01:00.000Z' })

    const absent = { id: 2, dailyStatus: 'absent', status: 'absent', ...inClassEntry }
    expect(getClassroomAttendanceStatus(absent, sessionKey)).toBe('unmarked')

    const leftEarly = { id: 3, dailyStatus: 'left-early', status: 'present', ...inClassEntry }
    expect(getClassroomAttendanceStatus(leftEarly, sessionKey)).toBe('unmarked')
  })

  it('buildClassroomSessionKey resolves to the same key for the same date/period regardless of scope', () => {
    const date = new Date('2026-09-24T10:00:00')
    const entireKey = buildClassroomSessionKey({ date, scopeType: 'entire', scopeValue: 'all', periodId: 2 })
    const classKey = buildClassroomSessionKey({ date, scopeType: 'class', scopeValue: 'yk-b', periodId: 2 })
    const groupKey = buildClassroomSessionKey({ date, scopeType: 'group', scopeValue: 'gemara-level-b', periodId: 2 })
    expect(classKey).toBe(entireKey)
    expect(groupKey).toBe(entireKey)

    // A different period is still a distinct session, regardless of scope.
    const otherPeriodKey = buildClassroomSessionKey({ date, scopeType: 'entire', scopeValue: 'all', periodId: 3 })
    expect(otherPeriodKey).not.toBe(entireKey)
  })

  it('switching scopes after a School Day attendance change cannot show contradictory in-class states for the same student', () => {
    // Same physical period, viewed through two different scopes (e.g. Entire School vs a
    // Class/Gemara group roster) must resolve to the exact same session key.
    const date = new Date('2026-09-24T10:00:00')
    const entireSessionKey = buildClassroomSessionKey({ date, scopeType: 'entire', scopeValue: 'all', periodId: 2 })
    const gemaraSessionKey = buildClassroomSessionKey({ date, scopeType: 'group', scopeValue: 'gemara-level-b', periodId: 2 })

    const markedInClass = {
      id: 42,
      name: 'Avi Eisenberg',
      dailyStatus: 'present',
      status: 'present',
      classLog: [],
    }
    const withPresence = {
      ...markedInClass,
      ...buildClassroomAttendanceFields(markedInClass, { sessionKey: entireSessionKey, status: 'present', actingStaffName: 'Rabbi Cohen', recordedAt: '2026-09-24T10:01:00.000Z' }),
    }
    expect(getClassroomAttendanceStatus(withPresence, entireSessionKey)).toBe('present')
    expect(getClassroomAttendanceStatus(withPresence, gemaraSessionKey)).toBe('present')

    // School Day attendance is corrected to Not Arrived — both scopes must immediately agree.
    const nowNotArrived = { ...withPresence, dailyStatus: 'not-arrived', status: 'not-arrived' }
    expect(getClassroomAttendanceStatus(nowNotArrived, entireSessionKey)).toBe('unmarked')
    expect(getClassroomAttendanceStatus(nowNotArrived, gemaraSessionKey)).toBe('unmarked')
  })

  it('resolveCanonicalStudent always reads the freshest copy of a student, even if a scoped roster still holds a stale one', () => {
    const staleCopy = { id: 42, name: 'Avi Eisenberg', dailyStatus: 'present', status: 'present', classLog: [] }
    const freshCopy = { ...staleCopy, dailyStatus: 'not-arrived', status: 'not-arrived' }

    // The canonical lookup is built from the freshest full roster (e.g. schoolStudents).
    const lookup = buildStudentLookup([freshCopy])

    // A different scope's roster array still hands back the stale object reference.
    expect(resolveCanonicalStudent(lookup, staleCopy)).toBe(freshCopy)
    expect(resolveCanonicalStudent(lookup, staleCopy).dailyStatus).toBe('not-arrived')

    // A student missing from the lookup (e.g. not in this particular roster) falls back to itself.
    const unrelated = { id: 99, name: 'Other Student', classLog: [] }
    expect(resolveCanonicalStudent(lookup, unrelated)).toBe(unrelated)
  })

  it('Gavriel Stamler: Entire School and Class scope agree he is gray/not-in-class once School Day flips to Not Arrived, even with a stale location `status`', () => {
    // AttendancePage's School-Day "Not Arrived" action only ever writes `dailyStatus`; it does
    // not (and per this test, need not) touch the separate `status` field, which can remain a
    // leftover 'present' from earlier in the day. isInSchool()/getClassroomAttendanceStatus()
    // must still resolve correctly from dailyStatus alone.
    const date = new Date('2026-09-24T09:00:00')
    const entireSessionKey = buildClassroomSessionKey({ date, scopeType: 'entire', scopeValue: 'all', periodId: 1 })
    const classSessionKey = buildClassroomSessionKey({ date, scopeType: 'class', scopeValue: 'yk-b', periodId: 1 })

    const classes = [{ id: 'yk-a', name: '8th Grade', grade: '8th Grade', teacher: '' }, { id: 'yk-b', name: '7th Grade', grade: '7th Grade', teacher: '' }]
    const assignments = { 42: { classId: 'yk-b', divisionKey: 'yeshiva_ketana' } }

    const presentAndInClass = applyStudentClassAssignments(
      [{ id: 42, name: 'Gavriel Stamler', dailyStatus: 'present', status: 'present', is_active: true, classLog: [] }],
      assignments,
      classes,
    )[0]
    const inClassGavriel = {
      ...presentAndInClass,
      ...buildClassroomAttendanceFields(presentAndInClass, { sessionKey: entireSessionKey, status: 'present', actingStaffName: 'Rabbi Cohen', recordedAt: '2026-09-24T09:05:00.000Z' }),
    }

    // Dashboard -> TeachingMode data path: schoolStudents (allStudents) and the per-scope roster
    // both resolve through the same canonical lookup built from the fullest roster.
    const schoolStudents = [inClassGavriel]
    const studentLookup = buildStudentLookup(schoolStudents)

    // Sanity check before the School Day correction: he reads as in-class in both scopes.
    const classRosterBefore = getTeachingClassRoster({ schoolStudents, authorizedStudents: schoolStudents, selectedClass: 'yk-b' })
    expect(getClassroomAttendanceStatus(resolveCanonicalStudent(studentLookup, schoolStudents[0]), entireSessionKey)).toBe('present')
    expect(getClassroomAttendanceStatus(resolveCanonicalStudent(studentLookup, classRosterBefore[0]), classSessionKey)).toBe('present')

    // School Day is corrected to Not Arrived — only dailyStatus changes; `status` is left stale.
    const nowNotArrived = { ...inClassGavriel, dailyStatus: 'not-arrived' }
    const schoolStudentsAfter = [nowNotArrived]
    const studentLookupAfter = buildStudentLookup(schoolStudentsAfter)
    const classRosterAfter = getTeachingClassRoster({ schoolStudents: schoolStudentsAfter, authorizedStudents: schoolStudentsAfter, selectedClass: 'yk-b' })

    expect(nowNotArrived.status).toBe('present') // confirms the field really is left stale, as in production

    // Entire School scope
    expect(getClassroomAttendanceStatus(resolveCanonicalStudent(studentLookupAfter, schoolStudentsAfter[0]), entireSessionKey)).toBe('unmarked')
    // Class scope must agree — no contradiction between scopes or across the stale `status` field.
    expect(getClassroomAttendanceStatus(resolveCanonicalStudent(studentLookupAfter, classRosterAfter[0]), classSessionKey)).toBe('unmarked')
  })
})
