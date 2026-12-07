import { useState } from 'react'
import { isInActiveClass } from '../utils/attendancePresence'
import PrintClassList from './PrintClassList'
import SecureDaveningTool from './SecureDaveningTool'
import ShachrisWorkspace from './ShachrisWorkspace'
import { secureShachrisBackend } from '../services/shachrisService'
import { resolveActorName, resolveStudentClassId, resolveStudentClassIds } from './dashboardData'
import {
  buildClassroomAttendanceScopeOptions,
  getAttendanceCode,
  getAttendanceDateKey,
  getAttendanceDateRange,
  getAttendanceHistory,
  getAttendanceWeekRange,
  getDailyAttendanceStatus,
  getCurrentLocationStatus,
  hasConfirmedArrival,
  isInClassroom,
  isInSchool,
  isLocationUnknown,
  isOutOfSchool,
} from '../utils/attendancePresence'
import { getInstructionalGroupStudentIds, getStudentInstructionalGroup, useCurrentInstructionalPeriod } from '../utils/instructionalGroupUtils'

type AttendanceStudent = { id: number | string; [key: string]: unknown }

export default function AttendancePage({
  students,
  setStudents,
  role,
  userName,
  attFilter,
  setAttFilter,
  filteredStudents,
  openStudent,
  persistStudentFields,
  persistStudentFieldsBulk,
  STAFF,
  S,
  initials,
  isVIP = (_student: AttendanceStudent) => false,
  DAYS,
  CLASSES,
  statusColor,
  statusEmoji,
  statusLabel,
  instructionalPeriods = [],
  instructionalGroups = [],
  instructionalGroupMemberships = [],
  primaryClassIdsByStudent = {},
  additionalClassIdsByStudent = {},
}) {
  const [leavePopup, setLeavePopup] = useState(null)
  const [leaveReason, setLeaveReason] = useState('therapy')
  const [leaveStaffSearch, setLeaveStaffSearch] = useState('')
  const [leaveStaffId, setLeaveStaffId] = useState('')
  const [dailyView, setDailyView] = useState('daily')
  const [collapsed, setCollapsed] = useState(false)
  const [undoStack, setUndoStack] = useState([])
  const [latePopup, setLatePopup] = useState(null)
  const [lateTime, setLateTime] = useState('')
  const [lateReason, setLateReason] = useState('no-reason')
  const [lateNote, setLateNote] = useState('')
  const [departurePopup, setDeparturePopup] = useState(null)
  const [departureTime, setDepartureTime] = useState('')
  const [departureReason, setDepartureReason] = useState('dismissed')
  const [departureNote, setDepartureNote] = useState('')
  const [showPrintClassList, setShowPrintClassList] = useState(false)
  const [showDaveningChecklist, setShowDaveningChecklist] = useState(false)
  const [showShachris, setShowShachris] = useState(false)
  const actingStaffName = resolveActorName(userName, role)
  const dailyAttendanceStudents = students.filter(student => student?.is_active !== false)
  const [selectedDailyStudentIds, setSelectedDailyStudentIds] = useState<Set<string>>(() => new Set())
  const selectedDailyCount = dailyAttendanceStudents.filter(student => selectedDailyStudentIds.has(String(student.id))).length
  const allDailyStudentsSelected = dailyAttendanceStudents.length > 0 && selectedDailyCount === dailyAttendanceStudents.length
  const currentInstructionalPeriod = useCurrentInstructionalPeriod(instructionalPeriods)

  // Classroom Attendance Mode: fast per-class/group roster for teachers/rebbeim.
  const [classroomTeacherFilter, setClassroomTeacherFilter] = useState('')
  const [classroomScopeId, setClassroomScopeId] = useState('')

  const classroomScopeOptions = buildClassroomAttendanceScopeOptions(CLASSES || [], instructionalGroups || [], classroomTeacherFilter)

  const classroomTeacherOptions = Array.from(new Set(buildClassroomAttendanceScopeOptions(CLASSES || [], instructionalGroups || []).map(scope => scope.teacher).filter(Boolean))).sort()

  function studentsInClassroomScope(list, scopeId) {
    if (!scopeId) return list
    const isGroupScope = (instructionalGroups || []).some(group => group.id === scopeId)
    if (isGroupScope) {
      const memberIds = new Set(getInstructionalGroupStudentIds(scopeId, instructionalGroupMemberships || []))
      return list.filter(student => memberIds.has(Number(student.id)))
    }
    return list.filter(student => resolveStudentClassIds(student, additionalClassIdsByStudent).includes(scopeId))
  }

  const classroomStudents = studentsInClassroomScope(dailyAttendanceStudents, classroomScopeId)

  function expectedInstructionalGroup(studentId) {
    if (!currentInstructionalPeriod) return null
    return getStudentInstructionalGroup(studentId, currentInstructionalPeriod.id, instructionalGroups, instructionalGroupMemberships)
  }

  function currentLocalTimeValue() {
    const now = new Date()
    return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
  }

  function buildArrivalDetails(status, timeArrived = currentLocalTimeValue(), existingDetails = null) {
    return {
      ...(existingDetails || {}),
      timeArrived,
      reason: status === 'late' ? existingDetails?.reason || 'no-reason' : 'checked-in',
      note: status === 'late' ? existingDetails?.note || '' : '',
      markedBy: actingStaffName,
      markedAt: new Date().toISOString(),
    }
  }

  function buildDepartureDetails(timeDeparted = currentLocalTimeValue(), existingDetails = null) {
    return {
      ...(existingDetails || {}),
      timeDeparted,
      reason: existingDetails?.reason || 'dismissed',
      note: existingDetails?.note || '',
      markedBy: actingStaffName,
      markedAt: new Date().toISOString(),
    }
  }

  function buildDailyDetailsForStatus(status, student, timeValue = currentLocalTimeValue()) {
    if (status === 'present') {
      return {
        lateDetails: buildArrivalDetails(status, timeValue, student.lateDetails),
        departureDetails: student.departureDetails || null,
      }
    }

    if (status === 'late') {
      return {
        lateDetails: buildArrivalDetails(status, timeValue, student.lateDetails),
        departureDetails: student.departureDetails || null,
      }
    }

    if (status === 'left-early') {
      return {
        lateDetails: student.lateDetails || null,
        departureDetails: buildDepartureDetails(timeValue, student.departureDetails),
      }
    }

    return {
      lateDetails: null,
      departureDetails: null,
    }
  }

  function toggleDailyStudentSelection(id) {
    const key = String(id)
    setSelectedDailyStudentIds(previous => {
      const next = new Set(previous)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      return next
    })
  }

  function setAllDailyStudentsSelected(selected) {
    setSelectedDailyStudentIds(
      selected
        ? new Set(dailyAttendanceStudents.map(student => String(student.id)))
        : new Set(),
    )
  }

  function buildClassLogEntry(type, note, extra: { staffId?: number | string | null; attendanceStatus?: string; arrivalTime?: string; departureTime?: string } = {}) {
    return {
      time: new Date().toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
      type,
      note,
      staffId: extra.staffId || null,
      staffName: actingStaffName,
      recordedAt: new Date().toISOString(),
      ...(extra.attendanceStatus ? { attendanceStatus: extra.attendanceStatus } : {}),
      ...(extra.arrivalTime ? { arrivalTime: extra.arrivalTime } : {}),
      ...(extra.departureTime ? { departureTime: extra.departureTime } : {}),
    }
  }

  async function saveStudentFields(id, fields) {
    const success = await persistStudentFields(id, fields)
    if (!success) alert('Unable to save student status to Supabase.')
    return success
  }

  async function updateDailyTime(student, field, value) {
    const original = students.find(s => Number(s.id) === Number(student.id))
    if (!original) return

    const nextDetails = field === 'arrival'
      ? { ...(original.lateDetails || {}), timeArrived: value, markedBy: actingStaffName, markedAt: new Date().toISOString() }
      : { ...(original.departureDetails || {}), timeDeparted: value, markedBy: actingStaffName, markedAt: new Date().toISOString() }
    const fields = field === 'arrival'
      ? { lateDetails: nextDetails, classLog: [...(original.classLog || []), buildClassLogEntry('late-details', `Arrival time updated by ${actingStaffName}`, { arrivalTime: value })] }
      : { departureDetails: nextDetails, classLog: [...(original.classLog || []), buildClassLogEntry('departure-details', `Departure time updated by ${actingStaffName}`, { departureTime: value })] }

    setStudents(previous => previous.map(entry => (
      Number(entry.id) === Number(student.id)
        ? { ...entry, ...fields }
        : entry
    )))

    const success = await saveStudentFields(student.id, fields)
    if (!success) {
      setStudents(previous => previous.map(entry => (
        Number(entry.id) === Number(student.id)
          ? {
              ...entry,
              lateDetails: original.lateDetails,
              departureDetails: original.departureDetails,
              classLog: original.classLog,
            }
          : entry
      )))
    }
  }

  async function applyDailyStatusToStudents(targetStudents, status, options: { clearSelection?: boolean } = {}) {
    if (targetStudents.length === 0) return

    const eligibleStudents = status === 'left-early'
      ? targetStudents.filter(student => hasConfirmedArrival(student))
      : targetStudents
    if (eligibleStudents.length === 0) return

    const targetIds = new Set(eligibleStudents.map(student => String(student.id)))
    const snapshot = students
      .filter(student => targetIds.has(String(student.id)))
      .map(student => ({
        id: student.id,
        dailyStatus: getDailyAttendanceStatus(student),
        lateDetails: student.lateDetails || null,
        departureDetails: student.departureDetails || null,
        classLog: student.classLog || [],
      }))

    const updatesById = {}
    const bulkTimeValue = currentLocalTimeValue()
    eligibleStudents.forEach(student => {
      const nextDailyStatus = status === 'left-early'
        ? getDailyAttendanceStatus(student)
        : status
      const classLogEntry = buildClassLogEntry(
        status === 'left-early' ? 'departure-details' : 'attendance-update',
        status === 'left-early'
          ? `Left early marked by ${actingStaffName}`
          : `Attendance marked ${status} by ${actingStaffName}`,
        {
          attendanceStatus: nextDailyStatus,
          ...(status === 'late' ? { arrivalTime: bulkTimeValue } : {}),
          ...(status === 'left-early' ? { departureTime: bulkTimeValue } : {}),
        },
      )
      const dailyDetails = buildDailyDetailsForStatus(status, student, bulkTimeValue)

      updatesById[String(student.id)] = {
        dailyStatus: nextDailyStatus,
        ...dailyDetails,
        classLog: [...(student.classLog || []), classLogEntry],
      }
    })

    setUndoStack(previous => [...previous.slice(-9), { type: 'bulk', snapshot }])
    setStudents(previous => previous.map(student => {
      const update = updatesById[String(student.id)]
      return update ? { ...student, ...update } : student
    }))

    const success = await persistStudentFieldsBulk(
      eligibleStudents.map(student => ({
        id: student.id,
        fields: updatesById[String(student.id)],
      }))
    )

    if (!success) {
      setStudents(previous => previous.map(student => {
        if (!targetIds.has(String(student.id))) return student
        const saved = snapshot.find(entry => String(entry.id) === String(student.id))
        return saved
          ? {
              ...student,
              dailyStatus: saved.dailyStatus,
              lateDetails: saved.lateDetails,
              departureDetails: saved.departureDetails,
              classLog: saved.classLog,
            }
          : student
      }))
      alert('Unable to save all attendance statuses to Supabase.')
      return
    }

    if (options.clearSelection) {
      setSelectedDailyStudentIds(new Set())
    }
  }

  async function updateDailyStatus(id, status) {
    const original = students.find(s => Number(s.id) === Number(id))
    if (!original) return
    if (status === 'left-early' && !hasConfirmedArrival(original)) {
      alert('Mark the student Present or Late before recording an early departure.')
      return
    }

    setUndoStack(u => [
      ...u.slice(-19),
      {
        type: 'single',
        id,
        dailyStatus: getDailyAttendanceStatus(original),
        lateDetails: original.lateDetails || null,
        departureDetails: original.departureDetails || null,
        classLog: original.classLog || []
      }
    ])

    const nextDailyStatus = status === 'left-early'
      ? getDailyAttendanceStatus(original)
      : status
    const actionTimeValue = currentLocalTimeValue()
    const classLogEntry = buildClassLogEntry(
      status === 'left-early' ? 'departure-details' : 'attendance-update',
      status === 'left-early'
        ? `Left early marked by ${actingStaffName}`
        : `Attendance marked ${status} by ${actingStaffName}`,
      {
        attendanceStatus: nextDailyStatus,
        ...(status === 'late' ? { arrivalTime: actionTimeValue } : {}),
        ...(status === 'left-early' ? { departureTime: actionTimeValue } : {}),
      },
    )
    const updatedClassLog = [...(original.classLog || []), classLogEntry]
    const dailyDetails = buildDailyDetailsForStatus(status, original, actionTimeValue)

    setStudents(prev =>
      prev.map(s =>
        Number(s.id) === Number(id)
          ? {
              ...s,
              dailyStatus: nextDailyStatus,
              ...dailyDetails,
              classLog: updatedClassLog
            }
          : s
      )
    )

    if (status === 'late') {
      setLatePopup(id)
      setLateTime(actionTimeValue)
      setLateReason(original.lateDetails?.reason || 'no-reason')
      setLateNote(original.lateDetails?.note || '')
    } else if (status === 'left-early') {
      setDeparturePopup(id)
      setDepartureTime(actionTimeValue)
      setDepartureReason(original.departureDetails?.reason || 'dismissed')
      setDepartureNote(original.departureDetails?.note || '')
    }

    const success = await saveStudentFields(id, {
      dailyStatus: nextDailyStatus,
      ...dailyDetails,
      classLog: updatedClassLog
    })

    if (!success) {
      setStudents(prev =>
        prev.map(s =>
          Number(s.id) === Number(id)
            ? {
                ...s,
                dailyStatus: original.dailyStatus,
                lateDetails: original.lateDetails,
                departureDetails: original.departureDetails,
                classLog: original.classLog || []
              }
            : s
        )
      )
    }
  }

  async function undo() {
    if (undoStack.length === 0) return
    const last = undoStack[undoStack.length - 1]
    if (last.type === 'bulk') {
      setStudents(prev => prev.map(s => {
        const saved = last.snapshot.find(x => x.id === s.id)
        return saved
          ? {
              ...s,
              dailyStatus: saved.dailyStatus,
              lateDetails: saved.lateDetails,
              departureDetails: saved.departureDetails,
              classLog: saved.classLog,
            }
          : s
      }))
      const success = await persistStudentFieldsBulk(
        last.snapshot.map(saved => ({
          id: saved.id,
          fields: {
            dailyStatus: saved.dailyStatus,
            lateDetails: saved.lateDetails,
            departureDetails: saved.departureDetails,
            classLog: saved.classLog,
          }
        }))
      )
      if (!success) alert('Some attendance statuses could not be restored in Supabase.')
    } else {
      setStudents(prev => prev.map(s => s.id === last.id ? {
        ...s,
        dailyStatus: last.dailyStatus,
        lateDetails: last.lateDetails,
        departureDetails: last.departureDetails,
        classLog: last.classLog,
      } : s))
      await saveStudentFields(last.id, {
        dailyStatus: last.dailyStatus,
        lateDetails: last.lateDetails,
        departureDetails: last.departureDetails,
        classLog: last.classLog,
      })
    }
    setUndoStack(u => u.slice(0, -1))
  }

  async function confirmLate() {
    const studentId = latePopup
    if (!studentId) return

    const original = students.find(s => s.id === studentId)
    if (!original) return

    const lateDetails = buildArrivalDetails('late', lateTime || currentLocalTimeValue(), {
      ...(original.lateDetails || {}),
      reason: lateReason,
      note: lateNote,
    })

    const classLogEntry = buildClassLogEntry(
      'late-details',
      `Late details saved by ${actingStaffName}`,
      { arrivalTime: lateDetails.timeArrived },
    )
    const updatedClassLog = [...(original.classLog || []), classLogEntry]

    setStudents(prev =>
      prev.map(s =>
        s.id === studentId
          ? { ...s, lateDetails, classLog: updatedClassLog }
          : s
      )
    )

    const success = await saveStudentFields(studentId, {
      lateDetails,
      classLog: updatedClassLog,
    })

    if (!success) {
      setStudents(prev =>
        prev.map(s =>
          s.id === studentId
            ? {
                ...s,
                lateDetails: original.lateDetails,
                classLog: original.classLog,
              }
            : s
        )
      )
    }

    setLatePopup(null)
  }

  async function confirmDeparture() {
    const studentId = departurePopup
    if (!studentId) return

    const original = students.find(s => s.id === studentId)
    if (!original) return

    const departureDetails = buildDepartureDetails(departureTime || currentLocalTimeValue(), {
      ...(original.departureDetails || {}),
      reason: departureReason,
      note: departureNote,
    })

    const classLogEntry = buildClassLogEntry(
      'departure-details',
      `Departure details saved by ${actingStaffName}`,
      { departureTime: departureDetails.timeDeparted },
    )
    const updatedClassLog = [...(original.classLog || []), classLogEntry]

    setStudents(prev =>
      prev.map(s =>
        s.id === studentId
          ? { ...s, departureDetails, classLog: updatedClassLog }
          : s
      )
    )

    const success = await saveStudentFields(studentId, {
      departureDetails,
      classLog: updatedClassLog,
    })

    if (!success) {
      setStudents(prev =>
        prev.map(s =>
          s.id === studentId
            ? {
                ...s,
                departureDetails: original.departureDetails,
                classLog: original.classLog,
              }
            : s
        )
      )
    }

    setDeparturePopup(null)
  }

  async function clearDeparture(student) {
    const original = students.find(s => s.id === student.id)
    if (!original?.departureDetails) return

    const classLogEntry = buildClassLogEntry(
      'departure-cleared',
      `Early departure cleared by ${actingStaffName}`,
    )
    const updatedClassLog = [...(original.classLog || []), classLogEntry]

    setStudents(prev => prev.map(s => (
      s.id === student.id
        ? { ...s, departureDetails: null, classLog: updatedClassLog }
        : s
    )))

    const success = await saveStudentFields(student.id, {
      departureDetails: null,
      classLog: updatedClassLog,
    })
    if (!success) {
      setStudents(prev => prev.map(s => (
        s.id === student.id
          ? { ...s, departureDetails: original.departureDetails, classLog: original.classLog }
          : s
      )))
    }
  }

  const filteredStaff = leaveStaffSearch.length > 0
    ? STAFF.filter(st => st.name.toLowerCase().includes(leaveStaffSearch.toLowerCase()) || st.role.toLowerCase().includes(leaveStaffSearch.toLowerCase()))
    : STAFF

  async function handleToggle(s) {
    if (role === 'therapist' && isInClassroom(s)) {
      return
    }

    if (s.status === 'present') {
      setLeavePopup(s.id)
      setLeaveReason('therapy')
      setLeaveStaffSearch('')
      setLeaveStaffId('')
    } else {
      const original = s
      const wasNotInSchool = !isInSchool(s)
      const arrivedNow = currentLocalTimeValue()

      setStudents(prev => prev.map(x => {
        if (x.id !== s.id) return x

        if (!wasNotInSchool) {
          const classLogEntry = buildClassLogEntry(
            'in',
            `Returned to class (marked by ${actingStaffName})`
          )
          return {
            ...x,
            status: 'present',
            withStaff: null,
            unknownSince: null,
            classLog: [
              ...(x.classLog || []),
              classLogEntry
            ]
          }
        }

        const classLogEntry = buildClassLogEntry(
          'in',
          `Arrived late to yeshiva (marked by ${actingStaffName})`
        )
        return {
          ...x,
          status: 'present',
          dailyStatus: 'late',
          withStaff: null,
          unknownSince: null,
          lateDetails: {
            timeArrived: arrivedNow,
            reason: 'arrived-late',
            note: 'Marked present from School-Wide Mode',
            markedBy: actingStaffName,
            markedAt: new Date().toISOString(),
          },
          classLog: [
            ...(x.classLog || []),
            classLogEntry
          ]
        }
      }))

      const updatedStudent = students.find(s => s.id === original.id)
      const fields = wasNotInSchool
        ? {
            status: 'present',
            dailyStatus: 'late',
            withStaff: null,
            unknownSince: null,
            lateDetails: {
              timeArrived: arrivedNow,
              reason: 'arrived-late',
              note: 'Marked present from School-Wide Mode',
              markedBy: actingStaffName,
              markedAt: new Date().toISOString(),
            },
            classLog: updatedStudent?.classLog || []
          }
        : { status: 'present', withStaff: null, unknownSince: null, classLog: updatedStudent?.classLog || [] }
      const success = await saveStudentFields(s.id, fields)
      if (!success) {
        setStudents(prev => prev.map(x => x.id === s.id ? original : x))
      }
    }
  }

  async function confirmLeave() {
    const studentId = leavePopup
    if (!studentId) return
    const original = students.find(x => x.id === studentId)
    const statusMap = { therapy: 'therapy', 'with-bt': 'with-bt', menahel: 'unknown', hallway: 'unknown', other: 'unknown' }
    const newStatus = statusMap[leaveReason] || 'unknown'
    const unknownSince = newStatus === 'unknown' ? new Date().toISOString() : null
    const classLogEntry = buildClassLogEntry(
      'out',
      `Left class (${leaveReason})`,
      { staffId: leaveStaffId || null }
    )
    setStudents(prev => prev.map(x => x.id === studentId ? {
      ...x,
      status: newStatus,
      withStaff: leaveStaffId || null,
      unknownSince,
      classLog: [...(x.classLog || []), classLogEntry]
    } : x))
    setLeavePopup(null)

    const success = await saveStudentFields(studentId, {
      status: newStatus,
      withStaff: leaveStaffId || null,
      unknownSince,
      classLog: [...(original?.classLog || []), classLogEntry],
    })
    if (!success && original) {
      setStudents(prev => prev.map(x => x.id === studentId ? original : x))
    }
  }

  async function resolveFlaggedStudentsForClass(classId) {
    const classStudents = students.filter(s => s?.is_active !== false && resolveStudentClassId(s) === classId)
    const flaggedStudents = classStudents.filter(
      s => s.status === 'unknown' || s.status === 'not-arrived'
    )

    if (flaggedStudents.length === 0) return

    const snapshot = flaggedStudents.map(student => ({
      id: student.id,
      status: student.status,
      dailyStatus: student.dailyStatus,
      withStaff: student.withStaff,
      unknownSince: student.unknownSince || null,
      classLog: student.classLog || [],
    }))

    const updatesById = {}
    flaggedStudents.forEach(student => {
      const logEntry = buildClassLogEntry(
        'status-update',
        `Resolved from status board by ${actingStaffName}`
      )

      const nextDailyStatus =
        getDailyAttendanceStatus(student) === 'absent' ? 'late' : 'present'

      updatesById[student.id] = {
        status: 'present',
        dailyStatus: nextDailyStatus,
        withStaff: null,
        unknownSince: null,
        classLog: [...(student.classLog || []), logEntry],
      }
    })

    setStudents(prev => prev.map(student => {
      const update = updatesById[student.id]
      return update ? { ...student, ...update } : student
    }))

    const success = await persistStudentFieldsBulk(
      flaggedStudents.map(student => ({
        id: student.id,
        fields: updatesById[student.id],
      }))
    )

    if (!success) {
      const rollbackById = {}
      snapshot.forEach(saved => {
        rollbackById[saved.id] = saved
      })

      setStudents(prev => prev.map(student => {
        const rollback = rollbackById[student.id]
        return rollback ? { ...student, ...rollback } : student
      }))

      alert('Could not resolve all flagged students for this class.')
    }
  }

  const leaveStudent = leavePopup ? students.find(s => s.id === leavePopup) : null

  if (showShachris) return <ShachrisWorkspace backend={secureShachrisBackend} students={students} classes={CLASSES} actorName={actingStaffName} role={role} onClose={() => setShowShachris(false)} primaryClassIdsByStudent={primaryClassIdsByStudent} instructionalGroups={instructionalGroups} instructionalGroupMemberships={instructionalGroupMemberships} />

  return (
    <div>
      {latePopup && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.42)', zIndex: 500, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#fff', borderRadius: 14, width: 'min(94vw, 420px)', boxShadow: '0 24px 70px rgba(15,23,42,0.22)', overflow: 'hidden' }}>
            <div style={{ background: '#9a6a2a', padding: '14px 20px', color: '#fff' }}>
              <div style={{ fontWeight: 700, fontSize: 15 }}>{students.find(s => s.id === latePopup)?.name} - Late Details</div>
              <div style={{ fontSize: 12, opacity: 0.8, marginTop: 2 }}>Optional — fill in what you know</div>
            </div>
            <div style={{ padding: 18 }}>
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 6 }}>Time Arrived</div>
                <input type="time" value={lateTime} onChange={e => setLateTime(e.target.value)} style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 14, boxSizing: 'border-box' }} />
              </div>
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 8 }}>Reason</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {[['no-reason','No reason given'],['parent-called','Parent called ahead'],['sick','Sick / not feeling well'],['transport','Transportation issue'],['appointment','Doctor appointment'],['other','Other']].map(([val, label]) => (
                    <label key={val} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 8, border: `2px solid ${lateReason === val ? '#9a6a2a' : '#e5e7eb'}`, cursor: 'pointer', background: lateReason === val ? '#fffbeb' : '#fff' }}>
                      <input type="radio" name="lateReason" value={val} checked={lateReason === val} onChange={() => setLateReason(val)} />
                      <span style={{ fontWeight: lateReason === val ? 700 : 400, fontSize: 13 }}>{label}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 6 }}>Note (optional)</div>
                <input value={lateNote} onChange={e => setLateNote(e.target.value)} placeholder="e.g. Father called at 9am, said coming by 10..." spellCheck lang="en" style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 13, boxSizing: 'border-box' }} />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => setLatePopup(null)} style={{ ...S.btn('ghost'), flex: 1 }}>Skip</button>
                <button onClick={confirmLate} style={{ ...S.btn('primary'), flex: 1 }}>Save Details</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {leavePopup && leaveStudent && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.42)', zIndex: 500, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#fff', borderRadius: 14, width: 'min(94vw, 420px)', boxShadow: '0 24px 70px rgba(15,23,42,0.22)', overflow: 'hidden' }}>
            <div style={{ background: '#0f172a', padding: '16px 20px', color: '#fff' }}>
              <div style={{ fontWeight: 700, fontSize: 16 }}>{leaveStudent.name} is leaving class</div>
              <div style={{ fontSize: 12, opacity: 0.6, marginTop: 2 }}>Select reason for leaving</div>
            </div>
            <div style={{ padding: 20 }}>
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 8 }}>Reason</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {[
                    ['therapy', 'Therapy'],
                    ['with-bt', 'With BT'],
                    ['menahel', 'Called to Menahel'],
                    ['hallway', 'Location Unknown'],
                    ['other', 'Other'],
                  ].map(([val, label]) => (
                    <label key={val} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', borderRadius: 8, border: `2px solid ${leaveReason === val ? '#0f172a' : '#e5e7eb'}`, cursor: 'pointer', background: leaveReason === val ? '#f8fafc' : '#fff' }}>
                      <input type="radio" name="reason" value={val} checked={leaveReason === val} onChange={() => setLeaveReason(val)} />
                      <span style={{ fontWeight: leaveReason === val ? 700 : 400, fontSize: 14 }}>{label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {(leaveReason === 'therapy' || leaveReason === 'with-bt') && (
                <div style={{ marginBottom: 14 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 6 }}>With whom? (start typing)</div>
                  <input
                    value={leaveStaffSearch}
                    onChange={e => { setLeaveStaffSearch(e.target.value); setLeaveStaffId('') }}
                    placeholder="Type staff name..."
                    spellCheck
                    lang="en"
                    style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 13, boxSizing: 'border-box', marginBottom: 6 }}
                  />
                  {leaveStaffSearch.length > 0 && (
                    <div style={{ border: '1px solid #e5e7eb', borderRadius: 8, overflow: 'hidden' }}>
                      {filteredStaff.slice(0, 5).map(st => (
                        <div key={st.id} onClick={() => { setLeaveStaffId(st.id); setLeaveStaffSearch(st.name) }} style={{ padding: '8px 12px', cursor: 'pointer', fontSize: 13, background: leaveStaffId === st.id ? '#f8fafc' : '#fff', borderBottom: '1px solid #f8fafc' }}>
                          <span style={{ fontWeight: 600 }}>{st.name}</span>
                          <span style={{ color: '#64748b', marginLeft: 8, fontSize: 11 }}>{st.role}</span>
                        </div>
                      ))}
                      {filteredStaff.length === 0 && <div style={{ padding: '8px 12px', color: '#94a3b8', fontSize: 13 }}>No staff found</div>}
                    </div>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => setLeavePopup(null)} style={{ ...S.btn('ghost'), flex: 1 }}>Cancel</button>
                <button onClick={confirmLeave} style={{ ...S.btn('primary'), flex: 1 }}>Confirm</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {departurePopup && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.42)', zIndex: 500, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#fff', borderRadius: 14, width: 'min(94vw, 420px)', boxShadow: '0 24px 70px rgba(15,23,42,0.22)', overflow: 'hidden' }}>
            <div style={{ background: '#6d28d9', padding: '14px 20px', color: '#fff' }}>
              <div style={{ fontWeight: 700, fontSize: 15 }}>{students.find(s => s.id === departurePopup)?.name} - Left Early Details</div>
              <div style={{ fontSize: 12, opacity: 0.8, marginTop: 2 }}>Optional - fill in what you know</div>
            </div>
            <div style={{ padding: 18 }}>
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 6 }}>Time Departed</div>
                <input type="time" value={departureTime} onChange={e => setDepartureTime(e.target.value)} style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 14, boxSizing: 'border-box' }} />
              </div>
              <div style={{ marginBottom: 14 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 8 }}>Reason</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {[['dismissed','Dismissed'],['appointment','Appointment'],['sick','Sick / not feeling well'],['parent-pickup','Parent pickup'],['other','Other']].map(([val, label]) => (
                    <label key={val} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', borderRadius: 8, border: `2px solid ${departureReason === val ? '#6d28d9' : '#e5e7eb'}`, cursor: 'pointer', background: departureReason === val ? '#f5f3ff' : '#fff' }}>
                      <input type="radio" name="departureReason" value={val} checked={departureReason === val} onChange={() => setDepartureReason(val)} />
                      <span style={{ fontWeight: departureReason === val ? 700 : 400, fontSize: 13 }}>{label}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#334155', marginBottom: 6 }}>Note (optional)</div>
                <input value={departureNote} onChange={e => setDepartureNote(e.target.value)} placeholder="e.g. Parent picked up after lunch..." spellCheck lang="en" style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 13, boxSizing: 'border-box' }} />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button onClick={() => setDeparturePopup(null)} style={{ ...S.btn('ghost'), flex: 1 }}>Skip</button>
                <button onClick={confirmDeparture} style={{ ...S.btn('primary'), flex: 1 }}>Save Details</button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 18, gap: 10, flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 800, margin: 0, color: '#16243a' }}>School Day</h1>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>Attendance, arrivals, and live class status</div>
        </div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <button onClick={() => setShowPrintClassList(true)} style={{ ...S.btn('ghost'), padding: '7px 14px', fontSize: 12 }}>Print Class List</button>
          <button onClick={() => setShowShachris(true)} style={{ ...S.btn('primary'), padding: '7px 14px', fontSize: 12 }}>Shachris Live Session</button>
          <button onClick={() => setShowDaveningChecklist(true)} style={{ ...S.btn('ghost'), padding: '7px 14px', fontSize: 12 }}>Davening Checklist</button>
          <button onClick={() => setDailyView('classroom')} style={{ ...S.btn(dailyView === 'classroom' ? 'primary' : 'ghost'), padding: '7px 14px', fontSize: 12 }}>Classroom Mode</button>
          <button onClick={() => setDailyView('daily')} style={{ ...S.btn(dailyView === 'daily' ? 'primary' : 'ghost'), padding: '7px 14px', fontSize: 12 }}>Daily Check-In</button>
          <button onClick={() => setDailyView('class')} style={{ ...S.btn(dailyView === 'class' ? 'primary' : 'ghost'), padding: '7px 14px', fontSize: 12 }}>Class Toggle</button>
          <button onClick={() => setDailyView('status-board')} style={{ ...S.btn(dailyView === 'status-board' ? 'primary' : 'ghost'), padding: '7px 14px', fontSize: 12 }}>Status Board</button>
          <button onClick={() => setDailyView('weekly')} style={{ ...S.btn(dailyView === 'weekly' ? 'primary' : 'ghost'), padding: '7px 14px', fontSize: 12 }}>Weekly Record</button>
        </div>
      </div>

      {showPrintClassList && <PrintClassList students={students} classes={CLASSES} onClose={() => setShowPrintClassList(false)} S={S} primaryClassIdsByStudent={primaryClassIdsByStudent} additionalClassIdsByStudent={additionalClassIdsByStudent} instructionalGroups={instructionalGroups} instructionalGroupMemberships={instructionalGroupMemberships} />}
      {showDaveningChecklist && <SecureDaveningTool students={students} classes={CLASSES} actorName={actingStaffName} onClose={() => setShowDaveningChecklist(false)} S={S} primaryClassIdsByStudent={primaryClassIdsByStudent} additionalClassIdsByStudent={additionalClassIdsByStudent} instructionalGroups={instructionalGroups} instructionalGroupMemberships={instructionalGroupMemberships} />}

      {dailyView === 'daily' && (
        <div style={S.card}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 16 }}>
            {[
              ['Present', dailyAttendanceStudents.filter(s => getDailyAttendanceStatus(s) === 'present').length, '#56765f', 'present'],
              ['Absent', dailyAttendanceStudents.filter(s => getDailyAttendanceStatus(s) === 'absent').length, '#9f1239', 'absent'],
              ['Late', dailyAttendanceStudents.filter(s => getDailyAttendanceStatus(s) === 'late').length, '#9a6a2a', 'late'],
              ['Left Early', dailyAttendanceStudents.filter(s => Boolean(s.departureDetails) || getDailyAttendanceStatus(s) === 'left-early').length, '#6d28d9', 'left-early'],
              ['Not Arrived / Unconfirmed', dailyAttendanceStudents.filter(s => ['not-arrived', 'unconfirmed'].includes(getDailyAttendanceStatus(s))).length, '#64748b', 'unconfirmed'],
            ].map(([label, val, color, status]) => (
              <div key={label} onClick={() => { const filtered = dailyAttendanceStudents.filter(s => (status === 'left-early' && (Boolean(s.departureDetails) || getDailyAttendanceStatus(s) === 'left-early')) || getDailyAttendanceStatus(s) === status || (status === 'unconfirmed' && ['not-arrived', 'unconfirmed'].includes(getDailyAttendanceStatus(s)))); if (filtered.length > 0) { } }} style={{ textAlign: 'center', background: '#f8fafc', borderRadius: 8, padding: '12px', cursor: 'pointer', border: '2px solid transparent' }}
                onMouseEnter={e => { (e.currentTarget as HTMLElement).style.border = `2px solid ${color}` }}
                onMouseLeave={e => { (e.currentTarget as HTMLElement).style.border = '2px solid transparent' }}>
                <div style={{ fontSize: 28, fontWeight: 700, color }}>{val}</div>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>{label}</div>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div style={{ fontWeight: 700, fontSize: 14 }}>Who came to yeshiva today?</div>
            <div style={{ display: 'flex', gap: 8 }}>
              {undoStack.length > 0 && <button onClick={undo} style={{ ...S.btn('ghost'), padding: '5px 12px', fontSize: 12 }}>Undo</button>}
              <button onClick={() => setCollapsed(c => !c)} style={{ ...S.btn('ghost'), padding: '5px 12px', fontSize: 12 }}>{collapsed ? 'Expand All' : 'Collapse All'}</button>
              <button onClick={() => applyDailyStatusToStudents(dailyAttendanceStudents, 'present', { clearSelection: true })} style={{ ...S.btn('success'), padding: '5px 12px', fontSize: 12 }}>Mark All Present</button>
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14, padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 10, background: '#f8fafc' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, fontWeight: 700, color: '#334155', cursor: 'pointer' }}>
              <input type="checkbox" checked={allDailyStudentsSelected} onChange={event => setAllDailyStudentsSelected(event.target.checked)} />
              <span>Select All</span>
              <span style={{ color: '#64748b', fontWeight: 600 }}>({selectedDailyCount} selected)</span>
            </label>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button disabled={selectedDailyCount === 0} onClick={() => applyDailyStatusToStudents(dailyAttendanceStudents.filter(student => selectedDailyStudentIds.has(String(student.id))), 'present', { clearSelection: true })} style={{ ...S.btn(selectedDailyCount === 0 ? 'ghost' : 'success'), padding: '5px 10px', fontSize: 11, opacity: selectedDailyCount === 0 ? 0.55 : 1 }}>Selected Present</button>
              <button disabled={selectedDailyCount === 0} onClick={() => applyDailyStatusToStudents(dailyAttendanceStudents.filter(student => selectedDailyStudentIds.has(String(student.id))), 'absent', { clearSelection: true })} style={{ ...S.btn('ghost'), padding: '5px 10px', fontSize: 11, opacity: selectedDailyCount === 0 ? 0.55 : 1 }}>Selected Absent</button>
              <button disabled={selectedDailyCount === 0} onClick={() => applyDailyStatusToStudents(dailyAttendanceStudents.filter(student => selectedDailyStudentIds.has(String(student.id))), 'late', { clearSelection: true })} style={{ ...S.btn('ghost'), padding: '5px 10px', fontSize: 11, opacity: selectedDailyCount === 0 ? 0.55 : 1 }}>Selected Late</button>
              <button disabled={selectedDailyCount === 0} onClick={() => applyDailyStatusToStudents(dailyAttendanceStudents.filter(student => selectedDailyStudentIds.has(String(student.id))), 'left-early', { clearSelection: true })} style={{ ...S.btn('ghost'), padding: '5px 10px', fontSize: 11, opacity: selectedDailyCount === 0 ? 0.55 : 1 }}>Selected Left Early</button>
              <button disabled={selectedDailyCount === 0} onClick={() => applyDailyStatusToStudents(dailyAttendanceStudents.filter(student => selectedDailyStudentIds.has(String(student.id))), 'not-arrived', { clearSelection: true })} style={{ ...S.btn('ghost'), padding: '5px 10px', fontSize: 11, opacity: selectedDailyCount === 0 ? 0.55 : 1 }}>Selected Not Arrived</button>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: collapsed ? 'repeat(auto-fit, minmax(180px, 1fr))' : 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
            {dailyAttendanceStudents.map((s, i) => {
              const daily = getDailyAttendanceStatus(s)
              const isSelected = selectedDailyStudentIds.has(String(s.id))
              const colors = { present: '#56765f', absent: '#9f1239', late: '#9a6a2a', 'left-early': '#6d28d9', 'not-arrived': '#64748b', unconfirmed: '#94a3b8' }
              const labels = { present: 'Present', absent: 'Absent', late: 'Late', 'left-early': 'Left Early', 'not-arrived': 'Not Arrived', unconfirmed: 'Unconfirmed' }
              return (
                <div key={s.id} style={{ background: '#ffffff', border: `1px solid ${daily !== 'present' ? `${colors[daily] || '#94a3b8'}40` : '#e2e8f0'}`, borderLeft: `4px solid ${colors[daily] || '#94a3b8'}`, borderRadius: 10, padding: collapsed ? '10px 12px' : '12px 14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: collapsed ? 0 : 8 }}>
                    <input type="checkbox" checked={isSelected} onChange={() => toggleDailyStudentSelection(s.id)} aria-label={`Select ${s.name}`} />
                    <div style={S.avatar(i, 30)}>{initials(s.name)}</div>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: 12 }}>{s.name}</div>
                      <div style={{ fontSize: 11, color: colors[daily] || '#94a3b8', fontWeight: 600 }}>{labels[daily] || 'Unconfirmed'}</div>
                      {daily === 'present' && s.lateDetails?.timeArrived && (
                        <div style={{ fontSize: 10, color: '#64748b' }}>Check-in {s.lateDetails.timeArrived}</div>
                      )}
                      {daily === 'late' && s.lateDetails?.timeArrived && (
                        <div style={{ fontSize: 10, color: '#64748b' }}>Arrival {s.lateDetails.timeArrived}{s.lateDetails.note ? ` · ${s.lateDetails.note}` : ''}</div>
                      )}
                      {s.departureDetails?.timeDeparted && (
                        <div style={{ fontSize: 10, color: '#64748b' }}>Departure {s.departureDetails.timeDeparted}{s.departureDetails.note ? ` · ${s.departureDetails.note}` : ''}</div>
                      )}
                    </div>
                  </div>
                  {!collapsed && (
                    <div style={{ display: 'grid', gap: 6 }}>
                      {(daily === 'present' || daily === 'late') && (
                        <label style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', alignItems: 'center', gap: 6, fontSize: 10, color: '#64748b', fontWeight: 700 }}>
                          <span>{daily === 'late' ? 'Arrival' : 'Check-in'}</span>
                          <input type="time" value={s.lateDetails?.timeArrived || ''} onChange={event => updateDailyTime(s, 'arrival', event.target.value)} style={{ minWidth: 0, padding: '3px 5px', borderRadius: 5, border: '1px solid #e5e7eb', fontSize: 11 }} />
                        </label>
                      )}
                      {s.departureDetails && (
                        <label style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', alignItems: 'center', gap: 6, fontSize: 10, color: '#64748b', fontWeight: 700 }}>
                          <span>Departure</span>
                          <input type="time" value={s.departureDetails?.timeDeparted || ''} onChange={event => updateDailyTime(s, 'departure', event.target.value)} style={{ minWidth: 0, padding: '3px 5px', borderRadius: 5, border: '1px solid #e5e7eb', fontSize: 11 }} />
                        </label>
                      )}
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                      {[['present','Present'],['absent','Absent'],['late','Late'],['left-early','Left Early'],['not-arrived','Not Arrived']].map(([val, label]) => (
                        <button key={val} onClick={() => updateDailyStatus(s.id, val)}
                          style={{ padding: '4px 6px', borderRadius: 5, border: `1px solid ${daily === val ? colors[val] : '#e5e7eb'}`, background: daily === val ? colors[val] + '20' : '#fff', color: daily === val ? colors[val] : '#64748b', fontSize: 10, fontWeight: daily === val ? 700 : 400, cursor: 'pointer' }}>
                          {label}
                        </button>
                      ))}
                      </div>
                      {s.departureDetails && (
                        <button onClick={() => clearDeparture(s)} style={{ ...S.btn('ghost'), padding: '4px 6px', fontSize: 10, color: '#6d28d9' }}>Clear Left Early</button>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      )}

      {dailyView === 'classroom' && (
        <div style={S.card}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 14 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', marginBottom: 4 }}>Teacher / Rebbe</div>
              <select value={classroomTeacherFilter} onChange={e => { setClassroomTeacherFilter(e.target.value); setClassroomScopeId('') }} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 13, minWidth: 160 }}>
                <option value="">All teachers</option>
                {classroomTeacherOptions.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </div>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#64748b', marginBottom: 4 }}>Class / Group</div>
              <select value={classroomScopeId} onChange={e => setClassroomScopeId(e.target.value)} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #e5e7eb', fontSize: 13, minWidth: 200 }}>
                <option value="">Choose a class or group…</option>
                {classroomScopeOptions.map(scope => <option key={`${scope.kind}:${scope.id}`} value={scope.id}>{scope.name}{scope.teacher ? ` · ${scope.teacher}` : ''}{scope.kind === 'group' ? ' · Group' : ''}</option>)}
              </select>
            </div>
            {undoStack.length > 0 && <button onClick={undo} style={{ ...S.btn('ghost'), padding: '8px 14px', fontSize: 12 }}>Undo</button>}
          </div>

          {!classroomScopeId ? (
            <div style={{ padding: '30px 10px', textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>Pick a class or group above to start taking attendance.</div>
          ) : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 10, marginBottom: 16 }}>
                {[
                  ['Present', classroomStudents.filter(s => getDailyAttendanceStatus(s) === 'present').length, '#56765f'],
                  ['Late', classroomStudents.filter(s => getDailyAttendanceStatus(s) === 'late').length, '#9a6a2a'],
                  ['Absent', classroomStudents.filter(s => getDailyAttendanceStatus(s) === 'absent').length, '#9f1239'],
                  ['Left Early', classroomStudents.filter(s => Boolean(s.departureDetails) || getDailyAttendanceStatus(s) === 'left-early').length, '#6d28d9'],
                ].map(([label, val, color]) => (
                  <div key={label} style={{ textAlign: 'center', background: '#f8fafc', borderRadius: 10, padding: '14px 10px' }}>
                    <div style={{ fontSize: 30, fontWeight: 800, color }}>{val}</div>
                    <div style={{ fontSize: 12, color: '#64748b', marginTop: 2, fontWeight: 700 }}>{label}</div>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8, flexWrap: 'wrap' }}>
                <div style={{ fontWeight: 700, fontSize: 14 }}>{classroomStudents.length} student{classroomStudents.length === 1 ? '' : 's'} in this roster</div>
                <button onClick={() => applyDailyStatusToStudents(classroomStudents, 'present')} style={{ ...S.btn('success'), padding: '7px 14px', fontSize: 12 }}>Mark All Present</button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
                {classroomStudents.map((s, i) => {
                  const daily = getDailyAttendanceStatus(s)
                  const colors = { present: '#56765f', absent: '#9f1239', late: '#9a6a2a', 'left-early': '#6d28d9', 'not-arrived': '#64748b', unconfirmed: '#94a3b8' }
                  const arrived = hasConfirmedArrival(s)
                  return (
                    <div key={s.id} style={{ background: '#fff', border: '1px solid #e2e8f0', borderLeft: `5px solid ${colors[daily] || '#94a3b8'}`, borderRadius: 12, padding: '12px 14px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                        <div style={S.avatar(i, 34)}>{initials(s.name)}</div>
                        <div style={{ flex: 1 }}>
                          <div style={{ fontWeight: 800, fontSize: 14 }}>{s.name}</div>
                          <div style={{ fontSize: 11, color: colors[daily] || '#94a3b8', fontWeight: 700 }}>
                            {daily === 'not-arrived' || daily === 'unconfirmed' ? 'Not marked yet' : (daily === 'left-early' ? 'Left Early' : daily.charAt(0).toUpperCase() + daily.slice(1))}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, marginBottom: arrived ? 8 : 0 }}>
                        {[['present', 'Present'], ['late', 'Late'], ['absent', 'Absent']].map(([val, label]) => (
                          <button key={val} onClick={() => updateDailyStatus(s.id, val)}
                            style={{ padding: '10px 6px', borderRadius: 8, border: `2px solid ${daily === val ? colors[val] : '#e5e7eb'}`, background: daily === val ? colors[val] + '20' : '#fff', color: daily === val ? colors[val] : '#334155', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                            {label}
                          </button>
                        ))}
                      </div>

                      {arrived && (
                        <div style={{ display: 'grid', gap: 6 }}>
                          <label style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', alignItems: 'center', gap: 6, fontSize: 11, color: '#64748b', fontWeight: 700 }}>
                            <span>{daily === 'late' ? 'Arrival' : 'Check-in'}</span>
                            <input type="time" value={s.lateDetails?.timeArrived || ''} onChange={event => updateDailyTime(s, 'arrival', event.target.value)} style={{ minWidth: 0, padding: '4px 6px', borderRadius: 6, border: '1px solid #e5e7eb', fontSize: 12 }} />
                          </label>
                          {s.departureDetails ? (
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 6, alignItems: 'center' }}>
                              <label style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', alignItems: 'center', gap: 6, fontSize: 11, color: '#64748b', fontWeight: 700 }}>
                                <span>Left</span>
                                <input type="time" value={s.departureDetails?.timeDeparted || ''} onChange={event => updateDailyTime(s, 'departure', event.target.value)} style={{ minWidth: 0, padding: '4px 6px', borderRadius: 6, border: '1px solid #e5e7eb', fontSize: 12 }} />
                              </label>
                              <button onClick={() => clearDeparture(s)} style={{ ...S.btn('ghost'), padding: '4px 8px', fontSize: 11, color: '#6d28d9' }}>Clear</button>
                            </div>
                          ) : (
                            <button onClick={() => updateDailyStatus(s.id, 'left-early')} style={{ ...S.btn('ghost'), padding: '6px 8px', fontSize: 12, color: '#6d28d9', border: '1px solid #ddd6fe' }}>Mark Left Early</button>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </>
          )}
        </div>
      )}

      {dailyView === 'class' && (
        <div style={{ ...S.card, marginBottom: 16 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8, marginBottom: 16 }}>
            {[
              ['In Class', filteredStudents.filter(s => isInActiveClass(s)).length, '#56765f'],
              ['Out of School', filteredStudents.filter(s => isOutOfSchool(s)).length, '#9f1239'],
              ['Late Today', filteredStudents.filter(s => getDailyAttendanceStatus(s) === 'late').length, '#9a6a2a'],
              ['Therapy', filteredStudents.filter(s => getCurrentLocationStatus(s) === 'therapy').length, '#6d28d9'],
              ['With BT', filteredStudents.filter(s => getCurrentLocationStatus(s) === 'with-bt').length, '#3f6b76'],
              ['Unknown', filteredStudents.filter(s => isLocationUnknown(s)).length, '#9f1239'],
            ].map(([label, val, color]) => (
              <div key={label} style={{ textAlign: 'center', background: '#f8fafc', borderRadius: 8, padding: '10px 6px', border: `1px solid ${(val) > 0 ? color + '30' : '#e2e8f0'}` }}>
                <div style={{ fontSize: 22, fontWeight: 700, color: (val) > 0 ? color : '#94a3b8' }}>{val}</div>
                <div style={{ fontSize: 10, color: '#64748b', marginTop: 2 }}>{label}</div>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div style={{ fontWeight: 700, fontSize: 14 }}>Live Class Toggle</div>
            <button onClick={async () => {
              const targetIds = new Set(filteredStudents.map(s => Number(s.id)))
              if (targetIds.size === 0) return

              const snapshot = students.map(s => ({ ...s }))
              setStudents(prev => prev.map(s => (
                targetIds.has(Number(s.id))
                  ? { ...s, status: 'present', withStaff: null }
                  : s
              )))
              const success = await persistStudentFieldsBulk(
                filteredStudents.map(s => ({
                  id: s.id,
                  fields: { status: 'present', withStaff: null }
                }))
              )
              if (!success) {
                setStudents(snapshot)
                alert('Unable to save all student statuses to Supabase.')
              }
            }} style={{ ...S.btn('success'), padding: '5px 12px', fontSize: 12 }}>Mark All Present</button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
            {filteredStudents.map((s, i) => {
              const inClass = isInClassroom(s)
              const outOfSchool = isOutOfSchool(s)
              const dailyStatus = getDailyAttendanceStatus(s)
              const locationStatus = getCurrentLocationStatus(s)
              const withStaffObj = s.withStaff ? STAFF.find(st => st.id === s.withStaff) : null
              return (
                <div key={s.id} style={{ background:
                    outOfSchool
                      ? '#cbd5e1'
                      : s.status === 'unknown'
                        ? '#fee2e2'
                        : locationStatus === 'therapy'
                          ? '#f3e8ff'
                          : locationStatus === 'with-bt'
                            ? '#e0f2fe'
                            : inClass
                              ? '#f0fdf4'
                              : '#f8fafc',
                  border: `2px solid ${
                    outOfSchool
                      ? '#94a3b8'
                      : s.status === 'unknown'
                        ? '#fca5a5'
                        : locationStatus === 'therapy'
                          ? '#c4b5fd'
                          : locationStatus === 'with-bt'
                            ? '#7dd3fc'
                            : inClass
                              ? '#86efac'
                              : '#e2e8f0'
                  }`, borderRadius: 10, padding: '12px 14px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                    <div style={S.avatar(i, 30)}>{initials(s.name)}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.name}</div>
                      {withStaffObj && <div style={{ fontSize: 10, color: '#3f6b76', fontWeight: 600 }}>👤 {withStaffObj.name}</div>}
                      {!inClass && !withStaffObj && <div style={{ fontSize: 10, color: '#536579', fontWeight: 600 }}>Daily: {dailyStatus} · Location: {locationStatus === 'not-confirmed' ? 'Not confirmed' : locationStatus === 'present' ? 'In Class' : statusLabel[locationStatus] || locationStatus}</div>}
                      <div style={{ fontSize: 10, color: '#64748b', marginTop: 2 }}>Expected now: {expectedInstructionalGroup(s.id)?.name || (currentInstructionalPeriod ? 'No group assigned' : 'No current period')}</div>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 11, color: inClass ? '#4b6854' : '#9f1239', fontWeight: 600 }}>{inClass ? 'In Class' : 'Left Class'}</span>
                    <div onClick={() => (role !== 'therapist' || !inClass) && handleToggle(s)} style={{ width: 44, height: 24, borderRadius: 12, background: inClass ? '#56765f' : '#e5e7eb', position: 'relative', cursor: role !== 'therapist' || !inClass ? 'pointer' : 'default', transition: 'background 0.2s' }}>
                      <div style={{ position: 'absolute', top: 2, left: inClass ? 22 : 2, width: 20, height: 20, borderRadius: '50%', background: '#fff', transition: 'left 0.2s', boxShadow: '0 1px 3px rgba(0,0,0,0.2)' }} />
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {dailyView === 'status-board' && (
        <div style={{ ...S.card, marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 10 }}>
            <div>
              <div style={{ fontWeight: 800, fontSize: 15, color: '#1e293b' }}>Class-wide Live Status Board</div>
              <div style={{ fontSize: 12, color: '#64748b', marginTop: 3 }}>Live counts of In Class / Absent / Therapy / Unknown with quick class-level resolution.</div>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
            {CLASSES.map(cls => {
              const classStudents = students.filter(s => s?.is_active !== false && resolveStudentClassId(s) === cls.id)
              if (classStudents.length === 0) return null

              const inClassCount = classStudents.filter(s => isInClassroom(s)).length
              const absentCount = classStudents.filter(s => getDailyAttendanceStatus(s) === 'absent').length
              const therapyCount = classStudents.filter(s => s.status === 'therapy' || s.status === 'with-bt').length
              const unknownCount = classStudents.filter(s => isLocationUnknown(s)).length
              const flaggedCount = classStudents.filter(s => isLocationUnknown(s)).length

              return (
                <div key={cls.id} style={{ border: '1px solid #e2e8f0', borderRadius: 12, background: '#fff', padding: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                    <div>
                      <div style={{ fontWeight: 800, fontSize: 14, color: '#1e293b' }}>{cls.name}</div>
                      <div style={{ fontSize: 11, color: '#64748b' }}>{cls.teacher}</div>
                    </div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: flaggedCount > 0 ? '#9f1239' : '#4b6854' }}>
                      {flaggedCount > 0 ? `${flaggedCount} flagged` : 'Clear'}
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8, marginBottom: 10 }}>
                    <div style={{ borderRadius: 8, background: '#f0fdf4', border: '1px solid #bbf7d0', padding: '8px 6px', textAlign: 'center' }}>
                      <div style={{ fontSize: 18, fontWeight: 800, color: '#166534' }}>{inClassCount}</div>
                      <div style={{ fontSize: 10, color: '#166534' }}>In Class</div>
                    </div>
                    <div style={{ borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', padding: '8px 6px', textAlign: 'center' }}>
                      <div style={{ fontSize: 18, fontWeight: 800, color: '#9f1239' }}>{absentCount}</div>
                      <div style={{ fontSize: 10, color: '#9f1239' }}>Absent</div>
                    </div>
                    <div style={{ borderRadius: 8, background: '#f5f3ff', border: '1px solid #ddd6fe', padding: '8px 6px', textAlign: 'center' }}>
                      <div style={{ fontSize: 18, fontWeight: 800, color: '#6d28d9' }}>{therapyCount}</div>
                      <div style={{ fontSize: 10, color: '#6d28d9' }}>Therapy</div>
                    </div>
                    <div style={{ borderRadius: 8, background: '#fff7ed', border: '1px solid #fed7aa', padding: '8px 6px', textAlign: 'center' }}>
                      <div style={{ fontSize: 18, fontWeight: 800, color: '#9a3412' }}>{unknownCount}</div>
                      <div style={{ fontSize: 10, color: '#9a3412' }}>Unknown</div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <div style={{ fontSize: 11, color: '#64748b' }}>{classStudents.length} students total</div>
                    <button
                      onClick={() => resolveFlaggedStudentsForClass(cls.id)}
                      disabled={flaggedCount === 0}
                      style={{ ...S.btn(flaggedCount > 0 ? 'primary' : 'ghost'), padding: '6px 10px', fontSize: 11 }}
                    >
                      Mark Now
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {dailyView === 'weekly' && (
        <div style={S.card}>
          <WeeklyRecord
            filteredStudents={filteredStudents}
            openStudent={openStudent}
            S={S}
            initials={initials}
            DAYS={DAYS}
            CLASSES={CLASSES}
          />
        </div>
      )}
    </div>
  )
}

function WeeklyRecord({ filteredStudents, openStudent, S, initials, DAYS, CLASSES }) {
  const [view, setView] = useState('daily')
  const initialRange = getAttendanceWeekRange(new Date(), DAYS.length)
  const [startDate, setStartDate] = useState(initialRange.startDate)
  const [endDate, setEndDate] = useState(initialRange.endDate)
  const dailyColors = {
    'P': ['#4b6854','#dcfce7'],
    'A': ['#9f1239','#fee2e2'],
    'L': ['#92400e','#fef3c7'],
    'LE': ['#5b5f7a','#f5f3ff'],
    'P/LE': ['#5b5f7a','#f5f3ff'],
    'L/LE': ['#5b5f7a','#f5f3ff'],
  }
  const dates = getAttendanceDateRange(startDate, endDate)

  function setWeek(reference) {
    const range = getAttendanceWeekRange(reference, DAYS.length)
    setStartDate(range.startDate)
    setEndDate(range.endDate)
  }

  function setMonth(reference) {
    const start = new Date(reference.getFullYear(), reference.getMonth(), 1)
    const end = new Date(reference.getFullYear(), reference.getMonth() + 1, 0)
    setStartDate(getAttendanceDateKey(start))
    setEndDate(getAttendanceDateKey(end))
  }

  function recordsFor(student) {
    return getAttendanceHistory(student, { startDate, endDate })
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 10, flexWrap: 'wrap' }}>
        <div><div style={{ fontWeight: 700, fontSize: 14 }}>📊 Attendance History</div><div style={{ color: '#64748b', fontSize: 11, marginTop: 2 }}>Real saved attendance for the selected dates.</div></div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button onClick={() => setView('daily')} style={{ ...S.btn(view === 'daily' ? 'primary' : 'ghost'), padding: '5px 12px', fontSize: 12 }}>📅 Daily Attendance</button>
          <button onClick={() => setView('class')} style={{ ...S.btn(view === 'class' ? 'primary' : 'ghost'), padding: '5px 12px', fontSize: 12 }}>🏫 Class Attendance</button>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 14, padding: '10px 12px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8 }}>
        <button onClick={() => setWeek(new Date())} style={{ ...S.btn('ghost'), padding: '6px 9px', fontSize: 11 }}>Current Week</button>
        <button onClick={() => { const date = new Date(); date.setDate(date.getDate() - 7); setWeek(date) }} style={{ ...S.btn('ghost'), padding: '6px 9px', fontSize: 11 }}>Previous Week</button>
        <button onClick={() => setMonth(new Date())} style={{ ...S.btn('ghost'), padding: '6px 9px', fontSize: 11 }}>This Month</button>
        <button onClick={() => { const date = new Date(); date.setMonth(date.getMonth() - 1); setMonth(date) }} style={{ ...S.btn('ghost'), padding: '6px 9px', fontSize: 11 }}>Previous Month</button>
        <label style={{ fontSize: 11, color: '#64748b', fontWeight: 700 }}>From<input type="date" value={startDate} onChange={event => setStartDate(event.target.value)} style={{ display: 'block', marginTop: 3, padding: '5px 7px', border: '1px solid #dbe4ef', borderRadius: 6, fontSize: 12 }} /></label>
        <label style={{ fontSize: 11, color: '#64748b', fontWeight: 700 }}>To<input type="date" value={endDate} onChange={event => setEndDate(event.target.value)} style={{ display: 'block', marginTop: 3, padding: '5px 7px', border: '1px solid #dbe4ef', borderRadius: 6, fontSize: 12 }} /></label>
        <span style={{ color: '#64748b', fontSize: 11, paddingBottom: 7 }}>{dates.length} day{dates.length === 1 ? '' : 's'}</span>
      </div>

      {view === 'daily' && (
        <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, minWidth: Math.max(620, 260 + dates.length * 64) }}>
          <thead>
            <tr style={{ borderBottom: '2px solid #e2e8f0' }}>
              <th style={{ textAlign: 'left', padding: '10px 12px' }}>Student</th>
              {dates.map(date => <th key={date} style={{ padding: 8, textAlign: 'center', whiteSpace: 'nowrap' }}>{new Date(`${date}T00:00:00`).toLocaleDateString([], { weekday: 'short', month: 'numeric', day: 'numeric' })}</th>)}
              <th style={{ padding: 8, textAlign: 'center' }}>P</th>
              <th style={{ padding: 8, textAlign: 'center' }}>A</th>
              <th style={{ padding: 8, textAlign: 'center' }}>L</th>
              <th style={{ padding: 8, textAlign: 'center' }}>LE</th>
            </tr>
          </thead>
          <tbody>
            {filteredStudents.map((s, i) => {
              const records = recordsFor(s)
              const recordsByDate = new Map(records.map(record => [record.date, record]))
              const attendanceCodes = dates.map(date => getAttendanceCode(recordsByDate.get(date)))
              return (
                <tr key={s.id} onClick={() => openStudent(s)} style={{ borderBottom: '1px solid #f8fafc', cursor: 'pointer' }}>
                  <td style={{ padding: '8px 12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <div style={S.avatar(i, 26)}>{initials(s.name)}</div>
                      <span style={{ fontWeight: 500 }}>{s.name}</span>
                    </div>
                  </td>
                  {dates.map((date, j) => {
                    const code = attendanceCodes[j]
                    const [color, bg] = dailyColors[code] || ['#94a3b8', 'transparent']
                    return (
                      <td key={date} style={{ padding: 8, textAlign: 'center' }}>
                        <span style={{ background: bg, color, padding: '2px 6px', borderRadius: 14, fontSize: 11, fontWeight: 600 }}>{code || '—'}</span>
                      </td>
                    )
                  })}
                  <td style={{ textAlign: 'center', padding: 8, fontWeight: 600 }}>{attendanceCodes.filter(d => d === 'P' || d === 'P/LE').length}</td>
                  <td style={{ textAlign: 'center', padding: 8, color: '#9f1239', fontWeight: 600 }}>{attendanceCodes.filter(d => d === 'A').length}</td>
                  <td style={{ textAlign: 'center', padding: 8, color: '#9a6a2a', fontWeight: 600 }}>{attendanceCodes.filter(d => d === 'L' || d === 'L/LE').length}</td>
                  <td style={{ textAlign: 'center', padding: 8, color: '#5b5f7a', fontWeight: 600 }}>{attendanceCodes.filter(d => d === 'LE' || d.endsWith('/LE')).length}</td>
                </tr>
              )
            })}
          </tbody>
        </table></div>
      )}

      {view === 'class' && (
        <div>
          {CLASSES.map(cls => {
            const clsStudents = filteredStudents.filter(s => s?.is_active !== false && resolveStudentClassId(s) === cls.id)
            if (clsStudents.length === 0) return null
            return (
              <div key={cls.id} style={{ marginBottom: 20 }}>
                <div style={{ fontWeight: 700, fontSize: 13, color: '#111827', marginBottom: 8, padding: '6px 10px', background: '#f8fafc', borderRadius: 6 }}>
                  🏫 {cls.name} · {cls.teacher}
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ borderBottom: '2px solid #e2e8f0' }}>
                      <th style={{ textAlign: 'left', padding: '8px 12px' }}>Student</th>
                      <th style={{ padding: 6, textAlign: 'center' }}>Present</th>
                      <th style={{ padding: 6, textAlign: 'center' }}>Absent</th>
                      <th style={{ padding: 6, textAlign: 'center' }}>Late</th>
                      <th style={{ padding: 6, textAlign: 'center' }}>Left Early</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clsStudents.map((s, i) => {
                      const records = recordsFor(s)
                      return (
                        <tr key={s.id} onClick={() => openStudent(s, 'attendance')} style={{ borderBottom: '1px solid #f8fafc', cursor: 'pointer' }}>
                          <td style={{ padding: '7px 12px' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                              <div style={S.avatar(i, 24)}>{initials(s.name)}</div>
                              <span style={{ fontWeight: 500 }}>{s.name}</span>
                            </div>
                          </td>
                          <td style={{ textAlign: 'center', padding: 6, fontWeight: 700 }}>{records.filter(record => record.status === 'present').length}</td>
                          <td style={{ textAlign: 'center', padding: 6, color: '#9f1239', fontWeight: 700 }}>{records.filter(record => record.status === 'absent').length}</td>
                          <td style={{ textAlign: 'center', padding: 6, color: '#9a6a2a', fontWeight: 700 }}>{records.filter(record => record.status === 'late').length}</td>
                          <td style={{ textAlign: 'center', padding: 6, color: '#5b5f7a', fontWeight: 700 }}>{records.filter(record => record.leftEarly).length}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
