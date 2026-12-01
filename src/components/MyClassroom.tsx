import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'
import TeachingMode from './TeachingMode'
import { statusColor, statusEmoji, statusLabel } from './dashboardData'
import { initials, S } from './dashboard/dashboardHelpers'
import './MyClassroom.css'

type Classroom = { class_id: string; class_name: string }
type PresenceEntry = {
  type: 'classroom-attendance'
  classroomSessionKey: string
  classroomStatus: 'present' | 'unmarked'
}
type RosterRow = {
  student_id: number
  student_name: string
  token_balance: number
  reminders: number
  status: string
  daily_status: string | null
  departed: boolean
  class_log: PresenceEntry[]
  session_key: string
}
type Student = {
  id: number
  name: string
  points: number
  token_balance: number
  reminders: number
  status: string
  dailyStatus: string | null
  departureDetails: true | null
  classLog: PresenceEntry[]
}
type PointAction = { studentId: number; pointsDelta: number; reason: string; metadata: { bulkSelectionSize: number } }

function GrantedClass({ classId, toolbar, active, onStart, className }: {
  classId: string
  toolbar: React.ReactNode
  active: boolean
  onStart: () => void
  className: string
}) {
  const [sessionKey, setSessionKey] = useState('')
  const [rosterVersion, setRosterVersion] = useState(0)
  const presencePending = useRef(new Set<number>())
  const [students, setStudents] = useState<Student[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    void supabase.rpc('teacher_classroom_roster', { p_class_id: classId }).then(({ data, error }) => {
      if (!current) return
      setLoading(false)
      if (error) {
        setError(error.message)
        return
      }
      setError('')
      const rows = (data as RosterRow[] | null) ?? []
      setSessionKey(rows[0]?.session_key ?? '')
      setStudents(rows.map(row => ({
        id: row.student_id,
        name: row.student_name,
        points: row.token_balance,
        token_balance: row.token_balance,
        reminders: row.reminders,
        status: row.status,
        dailyStatus: row.daily_status,
        departureDetails: row.departed ? true : null,
        classLog: row.class_log ?? [],
      })))
    })
    return () => { current = false }
  }, [classId, rosterVersion])
  const studentIds = useMemo(() => students.map(student => student.id), [students])

  async function recordStudentPointsAction(action: PointAction) {
    const { data, error } = await supabase.rpc('teacher_classroom_adjust_points', {
      p_class_id: classId,
      p_student_id: action.studentId,
      p_points_delta: action.pointsDelta,
      p_reason: action.reason,
      p_teaching_action: true,
      p_bulk_selection_size: action.metadata.bulkSelectionSize,
    })
    if (error) return false
    if (!data || !Number.isFinite(data.next_reminders)) {
      setRosterVersion(version => version + 1)
      return true
    }
    setStudents(previous => previous.map(student => student.id === action.studentId
      ? { ...student, points: data.next_points, token_balance: data.next_points, reminders: data.next_reminders }
      : student))
    return true
  }

  async function setClassroomPresence(studentId: number, status: 'present' | 'unmarked', reason?: string) {
    if (presencePending.current.has(studentId)) return false
    presencePending.current.add(studentId)
    try {
      const { data, error } = await supabase.rpc('teacher_classroom_set_presence', {
        p_class_id: classId,
        p_student_id: studentId,
        p_session_key: sessionKey,
        p_status: status,
        p_leave_reason: reason ?? null,
      })
      if (error || !data) {
        setRosterVersion(version => version + 1)
        return false
      }
      if (data.sessionKey && data.sessionKey !== sessionKey) {
        setSessionKey(data.sessionKey)
        setRosterVersion(version => version + 1)
      }
      setStudents(previous => previous.map(student => student.id === studentId
        ? { ...student, status: data.status, dailyStatus: data.dailyStatus ?? student.dailyStatus,
          departureDetails: typeof data.departed === 'boolean' ? (data.departed ? true : null) : student.departureDetails,
          classLog: data.classLog }
        : student))
      return true
    } finally {
      presencePending.current.delete(studentId)
    }
  }

  if (!active) return (
    <main className="hadran-classroom">
      {toolbar}
      <section className="hadran-classroom__content">
        <div className="hadran-classroom__ready">
          <h2>{className}</h2>
          {error ? <p role="alert">{error}</p> :
            <p>{loading ? 'Loading students…' : `${students.length} ${students.length === 1 ? 'student' : 'students'}`}</p>}
          <button className="hadran-classroom__primary" type="button" disabled={loading || Boolean(error)} onClick={onStart}>Start Class</button>
        </div>
      </section>
    </main>
  )

  if (loading || error || students.length === 0) return (
    <>{toolbar}<p role={error ? 'alert' : 'status'}>{error || (loading ? 'Loading roster…' : 'No active students in this class.')}</p></>
  )

  return (
    <TeachingMode
      restrictedToolbar={toolbar}
      restrictedPresence={sessionKey ? { sessionKey, save: setClassroomPresence } : null}
      students={students}
      allStudents={students}
      assignedStudentIds={studentIds}
      setStudents={setStudents}
      onExit={() => {}}
      isAdmin={false}
      role="teacher"
      userName=""
      S={S}
      STAFF={[]}
      CLASSES={[]}
      statusColor={statusColor}
      statusEmoji={statusEmoji}
      statusLabel={statusLabel}
      isVIP={() => false}
      initials={initials}
      persistStudentFields={async () => false}
      persistStudentFieldsBulk={async () => false}
      recordStudentPointsAction={recordStudentPointsAction}
    />
  )
}

export default function MyClassroom({ onLogout }: { onLogout: () => Promise<void> }) {
  const [classes, setClasses] = useState<Classroom[] | null>(null)
  const [classId, setClassId] = useState('')
  const [active, setActive] = useState(false)
  const selectedClass = classes?.find(item => item.class_id === classId)
  const [error, setError] = useState('')

  useEffect(() => {
    let current = true
    void supabase.rpc('teacher_classroom_classes').then(({ data, error }) => {
      if (!current) return
      setClasses(data ?? [])
      setError(error?.message ?? '')
    })
    return () => { current = false }
  }, [])

  const toolbar = (
    <header className="hadran-classroom hadran-classroom__header">
      <h1>My Classroom</h1>
      {Boolean(classes?.length) && (
        <label className="hadran-classroom__class">
          Class
          <select value={classId} disabled={active} onChange={event => setClassId(event.target.value)}>
            <option value="">Choose a class</option>
            {classes?.map(item => <option key={item.class_id} value={item.class_id}>{item.class_name}</option>)}
          </select>
        </label>
      )}
      {active && <button className="hadran-classroom__finish" type="button" onClick={() => setActive(false)}>Finish Class</button>}
      <button className="hadran-classroom__signout" type="button" onClick={() => void onLogout()}>Sign out</button>
    </header>
  )

  return selectedClass ? <GrantedClass
    key={`${classId}:${active}`}
    classId={classId}
    className={selectedClass.class_name}
    toolbar={toolbar}
    active={active}
    onStart={() => setActive(true)}
  /> : (
    <main className="hadran-classroom">
      {toolbar}
      {error && <p role="alert">{error}</p>}
      {classes === null && !error && <p role="status">Loading classes…</p>}
      {classes?.length === 0 && !error && <p>No classes have been assigned to your account.</p>}
    </main>
  )
}
