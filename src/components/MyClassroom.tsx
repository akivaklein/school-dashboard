import playSound from '../utils/playSound'
import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'
import type { ClassroomPointOption } from '../services/classBehaviorOptionsService'
import TeachingMode from './TeachingMode'
import { statusColor, statusEmoji, statusLabel } from './dashboardData'
import { initials, S } from './dashboard/dashboardHelpers'
import './MyClassroom.css'

type ClassroomSession = { id: string; class_id: string; interval: 1 | 2 }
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
type PointAction = {
  studentId: number
  pointsDelta: number
  reason: string
  metadata?: { bulkSelectionSize: number }
  classroomPointOption?: ClassroomPointOption
}

function GrantedClass({ classId, toolbar, session, onStart, className, sessionBusy }: {
  classId: string
  toolbar: React.ReactNode
  session: ClassroomSession | null
  sessionBusy: boolean
  onStart: () => void
  className: string
}) {
  const [sessionKey, setSessionKey] = useState('')
  const [rosterVersion, setRosterVersion] = useState(0)
  const presencePending = useRef(new Set<number>())
  const [intervalCounts, setIntervalCounts] = useState<Record<number, number>>({})
  const [students, setStudents] = useState<Student[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [pointError, setPointError] = useState('')
  const [pointChips, setPointChips] = useState<Array<{ event_id: number; student_id: number; points_delta: number; reason: string }>>([])
  const [chipsVersion, setChipsVersion] = useState(0)
  useEffect(() => {
    let current = true
    void supabase.rpc('teacher_classroom_point_chips', { p_class_id: classId, p_session_id: session?.id ?? null }).then(({ data }) => {
      if (current) setPointChips(Array.isArray(data) ? data : [])
    })
    return () => { current = false }
  }, [classId, session?.id, chipsVersion])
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
  useEffect(() => {
    let current = true
    setIntervalCounts({})
    if (session) {
      void supabase.rpc('teacher_classroom_interval_counts', { p_session_id: session.id }).then(({ data, error }) => {
        if (!current) return
        if (error) setError(error.message)
        else setIntervalCounts(data ?? {})
      })
    }
    return () => { current = false }
  }, [session?.id, session?.interval, rosterVersion])
  const studentIds = useMemo(() => students.map(student => student.id), [students])

  const [undoStack, setUndoStack] = useState<Array<{ eventId: number; studentId: number; label: string; delta: number }>>([])
  const [undoBusy, setUndoBusy] = useState(false)
  // Point changes go to the database one at a time so several students in one action cannot collide.
  const pointsQueue = useRef<Promise<unknown>>(Promise.resolve())
  function recordStudentPointsAction(action: PointAction): Promise<boolean> {
    const run = pointsQueue.current.then(() => recordStudentPointsOnce(action))
    pointsQueue.current = run.catch(() => undefined)
    return run
  }

  async function recordStudentPointsOnce(action: PointAction) {
    if (sessionBusy) return false
    setPointError('')
    const params = {
      ...(session ? { p_session_id: session.id, p_interval: session.interval } : {}),
      p_request_id: crypto.randomUUID(),
      p_class_id: classId,
      p_student_id: action.studentId,
      p_points_delta: action.pointsDelta,
      p_reason: action.reason,
      p_bulk_selection_size: action.metadata?.bulkSelectionSize ?? 1,
      p_manual: action.classroomPointOption?.manual ?? false,
      p_option_id: action.classroomPointOption?.behavior?.id ?? null,
      p_option_version: action.classroomPointOption?.behavior?.version ?? null,
    }
    const rpcName = session ? 'teacher_classroom_record_points' : 'teacher_classroom_record_points_outside_class'
    let result = await supabase.rpc(rpcName, params)
    if ([0, 502, 503, 504].includes(result.status)) {
      result = await supabase.rpc(rpcName, params)
    }
    const { data, error } = result
    if (error) {
      if (error.code === '22023' && error.message === 'The student does not have enough points.') {
        setPointError('A student did not have enough points for this deduction. Their balance and interval count did not change.')
      } else if (error.message === 'The classroom interval changed. Refresh and try again.'
        || error.message === 'Behavior options changed. Reopen Class Actions and try again.'
        || error.message === 'A reason is required for manual subtraction.') {
        setPointError(error.message)
      }
      return false
    }
    setChipsVersion(version => version + 1)
    const recordedEventId = data?.points_event_id ?? data?.event_id
    if (typeof recordedEventId === 'number') {
      const savedEventId: number = recordedEventId
      setUndoStack(previous => [...previous.slice(-19), { eventId: savedEventId, studentId: action.studentId, label: action.reason, delta: action.pointsDelta }])
    }
    if (Number.isFinite(data?.interval_deductions)) {
      setIntervalCounts(previous => ({
        ...previous,
        [action.studentId]: Math.max(previous[action.studentId] ?? 0, data.interval_deductions),
      }))
    }
    if (!data || !Number.isFinite(data.next_reminders)) {
      setRosterVersion(version => version + 1)
      return true
    }
    setStudents(previous => previous.map(student => student.id === action.studentId
      ? { ...student, points: data.next_points, token_balance: data.next_points, reminders: data.next_reminders }
      : student))
    return true
  }

  async function undoLastPoints(target?: { eventId: number; studentId: number }) {
    const entry = target ?? undoStack[undoStack.length - 1]
    if (!entry || undoBusy) return
    setUndoBusy(true)
    const { data, error } = await (session
      ? supabase.rpc('teacher_classroom_undo_points', { p_session_id: session.id, p_class_id: classId, p_points_event_id: entry.eventId })
      : supabase.rpc('teacher_classroom_undo_points_outside_class', { p_class_id: classId, p_points_event_id: entry.eventId }))
    if (error) {
      setPointError(error.message)
    } else {
      setPointError('')
      setUndoStack(previous => previous.filter(item => item.eventId !== entry.eventId))
    setChipsVersion(version => version + 1)
      if (Number.isFinite(data?.interval_deductions)) setIntervalCounts(previous => ({ ...previous, [entry.studentId]: data.interval_deductions }))
      if (data && Number.isFinite(data.next_points)) {
        setStudents(previous => previous.map(student => student.id === entry.studentId
          ? { ...student, points: data.next_points, token_balance: data.next_points, reminders: data.next_reminders }
          : student))
      } else {
        setRosterVersion(version => version + 1)
      }
    }
    setUndoBusy(false)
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


  const chipsByStudent: Record<number, Array<{ eventId: number; pointsDelta: number; reason: string }>> = {}
  for (const chip of pointChips) {
    if (!chipsByStudent[chip.student_id]) chipsByStudent[chip.student_id] = []
    chipsByStudent[chip.student_id].push({ eventId: chip.event_id, pointsDelta: chip.points_delta, reason: chip.reason })
  }

  if (loading || error || students.length === 0) return (
    <>{toolbar}<p role={error ? 'alert' : 'status'}>{error || (loading ? 'Loading roster…' : 'No active students in this class.')}</p></>
  )

  return (
    <TeachingMode
      restrictedToolbar={<>{toolbar}{pointError && <p role="alert">{pointError}</p>}{undoStack.length > 0 && <button type="button" className="hadran-classroom__undo" disabled={undoBusy} onClick={() => void undoLastPoints()}>{`Undo last: ${students.find(student => student.id === undoStack[undoStack.length - 1].studentId)?.name ?? 'student'}, ${undoStack[undoStack.length - 1].delta > 0 ? '+' : ''}${undoStack[undoStack.length - 1].delta}`}</button>}</>}
      restrictedIntervalCounts={intervalCounts}
      restrictedPointChips={chipsByStudent}
      onUndoPointChip={(eventId: number, studentId: number) => void undoLastPoints({ eventId, studentId })}
      behaviorClassId={classId}
      restrictedPresence={session && sessionKey ? { sessionKey, save: setClassroomPresence } : null}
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

function ClassCards({ classes, onOpen, busy, session }: { classes: Classroom[]; onOpen: (id: string) => void; busy: boolean; session: ClassroomSession | null }) {
  const [rosters, setRosters] = useState<Record<string, string[] | undefined>>({})
  useEffect(() => {
    let current = true
    classes.forEach(item => {
      void supabase.rpc('teacher_classroom_roster', { p_class_id: item.class_id }).then(({ data }) => {
        if (!current) return
        const names = ((data ?? []) as RosterRow[]).map(row => row.student_name).sort((a, b) => a.localeCompare(b))
        setRosters(previous => ({ ...previous, [item.class_id]: names }))
      })
    })
    return () => { current = false }
  }, [classes])
  return (
    <div className="hadran-classroom__cards">
      {classes.map(item => {
        const names = rosters[item.class_id]
        return (
          <section key={item.class_id} className="hadran-classroom__card">
            <h2>{item.class_name}</h2>
            {session?.class_id === item.class_id && <p role="status" className="hadran-classroom__live" style={{ margin: "0 0 8px", color: "#166534", fontWeight: 700 }}> Class in session  Interval {session.interval} of 2</p>}
            <p className="hadran-classroom__card-count">{names ? `${names.length} students` : 'Loading students...'}</p>
            {names && names.length > 0 && <ul className="hadran-classroom__card-names">{names.map(name => <li key={name}>{name}</li>)}</ul>}
            <button type="button" className="hadran-classroom__card-open" disabled={busy} onClick={() => onOpen(item.class_id)}>Open class</button>
          </section>
        )
      })}
    </div>
  )
}

export default function MyClassroom({ onLogout, teacherName = "" }: { onLogout: () => Promise<void>; teacherName?: string }) {
  const [classes, setClasses] = useState<Classroom[] | null>(null)
  const [classId, setClassId] = useState('')
  const [session, setSession] = useState<ClassroomSession | null>(null)
  const [sessionBusy, setSessionBusy] = useState(false)
  const [startCooldown, setStartCooldown] = useState(false)
  const selectedClass = classes?.find(item => item.class_id === classId)
  const [error, setError] = useState('')
  const [report, setReport] = useState<any>(null)
  const INTERVAL_REMINDER_MINUTES = 20
  const [intervalStart, setIntervalStart] = useState<string | null>(null)
  const [nowTick, setNowTick] = useState(() => Date.now())
  const [reminderDismissed, setReminderDismissed] = useState('')
  useEffect(() => {
    let alive = true
    if (!session?.id || session.interval !== 1) { setIntervalStart(null); return }
    void supabase.rpc('teacher_classroom_session_started_at', { p_session_id: session.id }).then(({ data }) => { if (alive && data) setIntervalStart(String(data)) })
    const t = window.setInterval(() => setNowTick(Date.now()), 15000)
    return () => { alive = false; window.clearInterval(t) }
  }, [session?.id, session?.interval])
  const minutesIn = intervalStart ? Math.floor((nowTick - new Date(intervalStart).getTime()) / 60000) : 0
  const showReminder = Boolean(session && session.interval === 1 && intervalStart && minutesIn >= INTERVAL_REMINDER_MINUTES && reminderDismissed !== session.id)
  useEffect(() => { if (showReminder) playSound('chime') }, [showReminder])

  useEffect(() => {
    let current = true
    void Promise.all([
      supabase.rpc('teacher_classroom_classes'),
      supabase.rpc('teacher_classroom_session', { p_action: 'current' }),
    ]).then(([grants, active]) => {
      if (!current) return
      setClasses(grants.data ?? [])
      setError(grants.error?.message ?? active.error?.message ?? '')
      if (active.data) {
        setSession(active.data)
        setClassId(active.data.class_id)
      }
    })
    return () => { current = false }
  }, [])

  async function changeSession(action: 'start' | 'next' | 'finish', targetClassId = classId) {
    if (sessionBusy || !targetClassId) return
    setSessionBusy(true)
    if (action === 'finish' && session?.id) {
      try {
        const { data: rep } = await supabase.rpc('teacher_classroom_report', { p_session_id: session.id })
        if (rep) setReport(rep)
      } catch (e) { console.error('Report failed', e) }
    }
    setError('')
    try {
      const { data, error } = await supabase.rpc('teacher_classroom_session', {
        p_action: action, p_class_id: targetClassId, p_session_id: session?.id ?? null,
      })
      if (error) setError(error.message)
      else {
        setSession(data)
        if (action === 'start') setClassId(targetClassId)
        if (action === 'finish') {
          setClassId('')
          setStartCooldown(true)
          window.setTimeout(() => setStartCooldown(false), 3000)
        }
      }
    } finally {
      setSessionBusy(false)
    }
  }

  async function handleSignOut() {
    // Signing out finishes a running class so the next sign-in starts with nobody marked In Class.
    if (session) {
      try {
        await supabase.rpc('teacher_classroom_session', { p_action: 'finish', p_class_id: session.class_id, p_session_id: session.id })
      } catch (error) {
        console.error('Failed to finish class on sign out:', error)
      }
    }
    await onLogout()
  }
  const reminderBanner = showReminder ? (
    <div role="alert" style={{ background: '#fff7ed', border: '2px solid #f59e0b', borderRadius: 12, padding: '10px 14px', margin: '8px 0', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontWeight: 700, color: '#92400e' }}>
      <span>{minutesIn} minutes into class. Give Interval 1 points (0 is fine), then start Interval 2.</span>
      <button type="button" disabled={sessionBusy} onClick={() => void changeSession('next')}>Start Interval 2</button>
      <button type="button" onClick={() => setReminderDismissed(session?.id || '')}>Later</button>
    </div>
  ) : null
  const fmtReportTime = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '')
  const reportStudents: any[] = Array.isArray(report?.students) ? report.students : []
  const reportModal = report ? (
    <div role="dialog" aria-modal="true" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 10000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ background: '#fff', borderRadius: 16, maxWidth: 680, width: '100%', maxHeight: '90vh', overflow: 'auto', padding: 20, color: '#1f2937', textAlign: 'left' }}>
        <h2 style={{ margin: '0 0 4px', fontSize: 22 }}>Class Report</h2>
        <p style={{ margin: '0 0 12px', color: '#6b7280', fontSize: 14 }}>
          {report.started_at ? `${new Date(report.started_at).toLocaleDateString()}  ${fmtReportTime(report.started_at)}  ${fmtReportTime(report.ended_at)}` : ''}
        </p>
        <p style={{ margin: '0 0 14px', fontSize: 16, fontWeight: 700 }}>
          Class total: {Number(report.total_points || 0) > 0 ? '+' : ''}{Number(report.total_points || 0)} pts  In class: {reportStudents.filter(r => r.was_in_class).length} of {reportStudents.length}
        </p>
        <div style={{ display: 'grid', gap: 8 }}>
          {reportStudents.map((r: any) => (
            <div key={r.student_id} style={{ border: '1px solid #e5e7eb', borderRadius: 10, padding: '8px 12px', background: r.was_in_class ? '#fff' : '#f9fafb' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontWeight: 700 }}>
                <span>{r.name}</span>
                <span style={{ color: Number(r.points) < 0 ? '#b91c1c' : '#047857' }}>{Number(r.points) > 0 ? '+' : ''}{Number(r.points || 0)} pts</span>
              </div>
              <div style={{ fontSize: 13, color: '#4b5563', marginTop: 2 }}>
                {r.was_in_class ? 'Was in class' : 'Not in class'}
                {'  '}Reminders: Interval 1 = {r.reminders_interval_1 || 0}, Interval 2 = {r.reminders_interval_2 || 0}
              </div>
              {Array.isArray(r.sign_outs) && r.sign_outs.length > 0 && (
                <div style={{ fontSize: 13, color: '#92400e', marginTop: 2 }}>
                  {r.sign_outs.map((o: any, i: number) => (
                    <div key={i}>Signed out {fmtReportTime(o.at)}{o.note ? `  ${o.note}` : ''}</div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
        <button type="button" onClick={() => setReport(null)} style={{ marginTop: 16, width: '100%', padding: '12px 16px', borderRadius: 10, border: 'none', background: '#244e7a', color: '#fff', fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>Close</button>
      </div>
    </div>
  ) : null



  const toolbar = (
    <>{reportModal}<header className="hadran-classroom hadran-classroom__header">
      <h1>My Classroom</h1>
        {teacherName && <span className="hadran-classroom__teacher" style={{ fontWeight: 700, color: "#244e7a" }}>{teacherName}</span>}
      {Boolean(classes?.length) && (
        <div className={session || classId ? "hadran-classroom__classes" : "hadran-classroom__classes hadran-classroom__classes--hidden"} role="group" aria-label="My classes">
          {classes?.map(item => (
            <button
              key={item.class_id}
              type="button"
              className={item.class_id === classId ? 'hadran-classroom__class-btn hadran-classroom__class-btn--active' : 'hadran-classroom__class-btn'}
              aria-pressed={item.class_id === classId}
              disabled={sessionBusy || (Boolean(session) && item.class_id !== classId)}
              onClick={() => setClassId(item.class_id)}
            >{item.class_name}</button>
          ))}
          {Boolean(session) && (classes?.length ?? 0) > 1 && <span className="hadran-classroom__hint">Class in progress. Finish it to switch classes.</span>}
        </div>
      )}
      {!session && classId && (
        <>
          <button className="hadran-classroom__class-btn hadran-classroom__class-btn--active" type="button" disabled={sessionBusy || startCooldown} onClick={() => void changeSession('start')}>Start class</button>
          <button className="hadran-classroom__class-btn" type="button" onClick={() => setClassId('')}>All classes</button>
        </>
      )}
      {session && (
        <>
          <strong>Interval {session.interval} of 2</strong>
          <button type="button" onClick={() => playSound('chime')}>🔔 Chime</button>{session.interval === 1 && <button type="button" disabled={sessionBusy} onClick={() => void changeSession('next')}>Start Interval 2</button>}
          <button className="hadran-classroom__finish" type="button" disabled={sessionBusy} onClick={() => void changeSession('finish')}>Finish Class</button>
        </>
      )}
      {error && <span role="alert">{error}</span>}
      <button className="hadran-classroom__signout" type="button" onClick={() => void handleSignOut()}>Sign out</button>
    </header>{reminderBanner}</>
  )

  return selectedClass ? <GrantedClass
    key={`${classId}:${session?.id ?? "ready"}:${session?.interval ?? 0}`}
    classId={classId}
    className={selectedClass.class_name}
    toolbar={toolbar}
    session={session}
    sessionBusy={sessionBusy || startCooldown}
    onStart={() => void changeSession("start")}
  /> : (
    <main className="hadran-classroom">
      {toolbar}
      {classes && classes.length > 0 && <ClassCards classes={classes} busy={sessionBusy || startCooldown} onOpen={setClassId} session={session} />}
      {classes === null && !error && <p role="status">Loading classes…</p>}
      {classes?.length === 0 && !error && <p>No classes have been assigned to your account.</p>}
    </main>
  )
}
