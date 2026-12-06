import { useEffect, useRef, useState } from 'react'
import { AlarmClock, ArrowLeft, ArrowDown, ArrowUp, Check, CheckCheck, Clock3, LogIn, LogOut, Settings2, SlidersHorizontal, Star, Users, X, RefreshCw, RotateCcw, CircleCheck, CircleAlert, Flag, Gift } from 'lucide-react'
import type { ShachrisSession, ShachrisSettings, ShachrisStartCorrectionState } from '../services/shachrisService'
import type { ShachrisBackend } from '../services/shachrisBackend'
import { calculateShachrisMinutesLate, calculateShachrisMinutesOut, completePresentShachrisRequirements, completeShachrisExpectation, hasMetShachrisExpectation, latestOpenShachrisLeave, localDateKey, nextShachrisSection, type ShachrisAssignment, type ShachrisRecord, type ShachrisStayAssignment } from '../utils/shachris'
import { calculateShachrisExtraSeconds, isShachrisLate, isShachrisReadyForCheck, isShachrisRosterStudent, needsShachrisAttention, shachrisPresenceLabel, shachrisGraceMinutes } from '../utils/shachris'
import ShachrisSettingsEditor from './ShachrisSettingsEditor'
import ShachrisWeeklyRecord from './ShachrisWeeklyRecord'
import './ShachrisWorkspace.css'

type Student = { id: number | string; name?: string; is_active?: boolean; age?: number | null }
type Props = {
  backend: ShachrisBackend
  liveOnly?: boolean
  students: Student[]
  classes: Array<{ id: number | string; name: string }>
  primaryClassIdsByStudent: Record<string | number, string>
  instructionalGroups: Array<{ id: string; name?: string; status?: string }>
  instructionalGroupMemberships: Array<{ group_id: string; student_id: number }>
  actorName: string
  role: string
  onClose?: () => void
}

function errorMessage(caught: unknown): string {
  if (caught && typeof caught === 'object' && 'message' in caught) return String(caught.message)
  return 'Could not save. Reload and try again.'
}

function formatTime(value: string | null | undefined): string {
  if (!value) return '--:--'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '--:--' : date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

function formatMinutes(value: number): string {
  return `${value} min`
}

export default function ShachrisWorkspace({ backend, liveOnly = false, students, primaryClassIdsByStudent, actorName, role, onClose }: Props) {
  const { bulkArriveAtShachrisStart, loadShachrisProgression, loadShachrisSettings, loadShachrisStayHistory, loadShachrisHistory, markShachrisMilestone, openShachrisSession, recordShachrisPresenceEvent, saveShachrisExpectation, saveShachrisRecords, saveShachrisStayRequirement, startShachrisSession, loadAccess } = backend
  const [date, setDate] = useState(localDateKey)
  const [scope, setScope] = useState('all')
  const [search, setSearch] = useState('')
  const [session, setSession] = useState<ShachrisSession | null>(null)
  const [settings, setSettings] = useState<ShachrisSettings | null>(null)
  const [records, setRecords] = useState<ShachrisRecord[]>([])
  const [canEdit, setCanEdit] = useState(false)
  const [canManage, setCanManage] = useState(false)
  const [resolvedRequest, setResolvedRequest] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [reload, setReload] = useState(0)
  const [view, setView] = useState<'live' | 'settings' | 'weekly'>('live')
  const [editingStudent, setEditingStudent] = useState<Student | null>(null)
  const [milestoneId, setMilestoneId] = useState('')
  const [requiredIds, setRequiredIds] = useState<string[]>([])
  const [reason, setReason] = useState('')
  const [duration, setDuration] = useState<'today' | 'future'>('today')
  const [history, setHistory] = useState<ShachrisAssignment[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState('')
  const [editingStayStudent, setEditingStayStudent] = useState<Student | null>(null)
  const [stayRequirementId, setStayRequirementId] = useState('')
  const [stayReason, setStayReason] = useState('')
  const [stayDuration, setStayDuration] = useState<'today' | 'future'>('today')
  const [stayHistory, setStayHistory] = useState<ShachrisStayAssignment[]>([])
  const [stayHistoryLoading, setStayHistoryLoading] = useState(false)
  const [stayHistoryError, setStayHistoryError] = useState('')
  const [clockNow, setClockNow] = useState(0)
  const [editingLateStudent, setEditingLateStudent] = useState<Student | null>(null)
  const [lateReason, setLateReason] = useState<NonNullable<ShachrisRecord['late_reason']>>('no_reason')
  const [lateReasonNote, setLateReasonNote] = useState('')
  const [lateExcused, setLateExcused] = useState(false)
  const [undoingArrival, setUndoingArrival] = useState<{ student: Student; record: ShachrisRecord; sessionId: string } | null>(null)
  const [arrivalCorrectionReason, setArrivalCorrectionReason] = useState('')
  const [flagging, setFlagging] = useState<{ student: Student; record: ShachrisRecord; sessionId: string } | null>(null)
  const [flagReason, setFlagReason] = useState<'talking' | 'not_davening' | 'other'>('talking')
  const [flagNote, setFlagNote] = useState('')
const treatGivenKey = `shachris-treat-given-${date}`
const [treatGiven, setTreatGiven] = useState<number[]>([])
const [hideTreatReasons, setHideTreatReasons] = useState<boolean>(() => { try { return localStorage.getItem('shachris-treat-hide-reasons') === '1' } catch { return false } })
useEffect(() => { try { setTreatGiven(JSON.parse(localStorage.getItem(treatGivenKey) || '[]')) } catch { setTreatGiven([]) } }, [treatGivenKey])
function toggleTreatGiven(studentId: number) {
setTreatGiven(current => {
const next = current.includes(studentId) ? current.filter(id => id !== studentId) : [...current, studentId]
try { localStorage.setItem(treatGivenKey, JSON.stringify(next)) } catch { /* storage unavailable */ }
return next
})
}
function changeHideTreatReasons(hide: boolean) {
setHideTreatReasons(hide)
try { localStorage.setItem('shachris-treat-hide-reasons', hide ? '1' : '0') } catch { /* storage unavailable */ }
}
  const [showTreatList, setShowTreatList] = useState(false)
  const [arrivalCorrectionConfirmed, setArrivalCorrectionConfirmed] = useState(false)
  const canCorrectStart = canEdit
  const [correctingStart, setCorrectingStart] = useState(false)
  const [startCorrection, setStartCorrection] = useState<ShachrisStartCorrectionState | null>(null)
  const [correctionMode, setCorrectionMode] = useState<'reset' | 'correct' | 'restart'>('reset')
  const [correctedStart, setCorrectedStart] = useState('')
  const [correctionReason, setCorrectionReason] = useState('')
  const [correctionConfirmed, setCorrectionConfirmed] = useState(false)
  const [reopening, setReopening] = useState(false)
  const [reopenReason, setReopenReason] = useState('')
  const [reopenConfirmed, setReopenConfirmed] = useState(false)
  const busyRef = useRef(false)
  const activeStudents = students.filter(student => isShachrisRosterStudent(student, primaryClassIdsByStudent[student.id])).sort((left, right) => String(left.name || '').localeCompare(String(right.name || '')))
  const studentIdsKey = activeStudents.map(student => Number(student.id)).filter(Number.isFinite).sort((left, right) => left - right).join(',')
  const requestKey = `${date}:${studentIdsKey}:${reload}:${role}`
  const loading = resolvedRequest !== requestKey
  const visibleStudents = activeStudents.filter(student => (scope === 'all' || primaryClassIdsByStudent[student.id] === scope.replace('class:', ''))
    && String(student.name || '').toLowerCase().includes(search.toLowerCase()))
  const visibleIds = new Set(visibleStudents.map(student => Number(student.id)))
  const visibleRecords = records.filter(record => visibleIds.has(record.student_id))
  const presentRequirements = completePresentShachrisRequirements(visibleRecords)
  const locked = loading || saving || !canEdit || !session || date !== localDateKey() || view !== 'live'
  const today = date === localDateKey()
  const graceMinutes = shachrisGraceMinutes(session?.config)
  const finishedAt = session?.milestone_times['live-session-ended']
  const liveActionsLocked = locked || Boolean(finishedAt)
  const timerEnd = finishedAt ? Date.parse(finishedAt) : Infinity

  useEffect(() => {
    const firstTick = window.setTimeout(() => setClockNow(Date.now()), 0)
    const timer = window.setInterval(() => setClockNow(Date.now()), 30000)
    return () => { window.clearTimeout(firstTick); window.clearInterval(timer) }
  }, [])

  useEffect(() => {
    if (view !== 'live') return
    let canceled = false
    void (async () => {
      try {
        const [loadedSettings, permissions] = await Promise.all([loadShachrisSettings(), loadAccess(role)])
        const studentIds = studentIdsKey ? studentIdsKey.split(',').map(Number) : []
        const savedHistory = date !== localDateKey() && loadShachrisHistory ? await loadShachrisHistory(date, date, studentIds) : null
        const opened = savedHistory ? { session: savedHistory.sessions[0] || null, records: savedHistory.records } : await openShachrisSession(date, studentIds)
        if (canceled) return
        setSettings(loadedSettings)
        setCanEdit(permissions.canEdit)
        setCanManage(permissions.canManage)
        setSession(opened.session)
        setRecords(opened.records)
        setError('')
        setStatus('')
      } catch (caught) {
        if (!canceled) {
          setSession(null)
          setRecords([])
          setError(errorMessage(caught))
        }
      } finally {
        if (!canceled) setResolvedRequest(`${date}:${studentIdsKey}:${reload}:${role}`)
      }
    })()
    return () => { canceled = true }
  }, [date, studentIdsKey, reload, role, loadShachrisSettings, loadAccess, openShachrisSession, view, loadShachrisHistory])

  useEffect(() => {
    if (!editingStudent) return
    let canceled = false
    void loadShachrisProgression(Number(editingStudent.id)).then(rows => { if (!canceled) setHistory(rows) }).catch(caught => { if (!canceled) setHistoryError(errorMessage(caught)) }).finally(() => { if (!canceled) setHistoryLoading(false) })
    return () => { canceled = true }
  }, [editingStudent, loadShachrisProgression])

  useEffect(() => {
    if (!editingStayStudent) return
    let canceled = false
    void loadShachrisStayHistory(Number(editingStayStudent.id)).then(rows => { if (!canceled) setStayHistory(rows) }).catch(caught => { if (!canceled) setStayHistoryError(errorMessage(caught)) }).finally(() => { if (!canceled) setStayHistoryLoading(false) })
    return () => { canceled = true }
  }, [editingStayStudent, loadShachrisStayHistory])

  async function updateRecords(changed: ShachrisRecord[]) {
    if (busyRef.current || locked || !session || !changed.length) return
    busyRef.current = true
    setSaving(true)
    setError('')
    setStatus('')
    const previous = records
    const changedById = new Map(changed.map(record => [record.student_id, record]))
    setRecords(previous.map(record => changedById.get(record.student_id) || record))
    try {
      const saved = await saveShachrisRecords(session.id, changed, actorName)
      const savedById = new Map(saved.map(record => [record.student_id, record]))
      setRecords(previous.map(record => savedById.get(record.student_id) || record))
      setStatus('All changes saved')
    } catch (caught) {
      setRecords(previous)
      setError(errorMessage(caught))
    } finally {
      busyRef.current = false
      setSaving(false)
    }
  }

  async function runRecordEdit(action: () => Promise<ShachrisRecord[] | ShachrisRecord>, successMessage: string) {
    if (busyRef.current || locked) return
    busyRef.current = true
    setSaving(true)
    setError('')
    setStatus('')
    try {
      const result = await action()
      const saved = Array.isArray(result) ? result : [result]
      const savedById = new Map(saved.map(record => [record.student_id, record]))
      setRecords(previous => previous.map(record => savedById.get(record.student_id) || record))
      setStatus(successMessage)
      return saved
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      busyRef.current = false
      setSaving(false)
    }
  }

  async function runAttendanceAction(action: () => Promise<ShachrisRecord[] | ShachrisRecord>, successMessage: string) {
    if (liveActionsLocked) return
    return runRecordEdit(action, successMessage)
  }

  async function startSession() {
    if (!session || liveActionsLocked || !today || busyRef.current) return
    busyRef.current = true
    setSaving(true)
    setError('')
    try {
      const started = await startShachrisSession(session.id, actorName)
      setSession(started)
      setStatus('Hodu started. Session time is set.')
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      busyRef.current = false
      setSaving(false)
    }
  }

  async function bulkArriveAtStart() {
    if (!session || !visibleRecords.length) return
    const ids = visibleRecords.filter(record => !record.arrival_at && record.presence === 'unmarked').map(record => record.student_id)
    await runAttendanceAction(() => bulkArriveAtShachrisStart(session.id, ids, actorName), `Marked ${ids.length} students In Shul at Hodu.`)
  }

  async function undoArrival() {
    const undo = backend.undoShachrisArrival
    if (!undoingArrival || !session || session.id !== undoingArrival.sessionId || liveActionsLocked || !undo) return
    const saved = await runAttendanceAction(() => undo({
      sessionId: undoingArrival.sessionId, studentId: undoingArrival.record.student_id, revision: undoingArrival.record.revision,
      reason: arrivalCorrectionReason, actorName, confirmed: arrivalCorrectionConfirmed,
    }), 'Arrival corrected. Previous Shul status restored; audit preserved.')
    if (saved) {
      setUndoingArrival(null)
      setEditingLateStudent(null)
    }
  }

  const treatReasonLabels = { talking: 'Talking / disturbing', not_davening: 'Not davening / following along', other: 'Other' } as const
  function treatReasonText(record: ShachrisRecord) {
    const label = record.treat_withheld_reason ? treatReasonLabels[record.treat_withheld_reason] : 'Flagged'
    return record.treat_withheld_note ? `${label}: ${record.treat_withheld_note}` : label
  }
  function openTreatFlag(student: Student, record: ShachrisRecord) {
    if (!session) return
    setFlagging({ student, record, sessionId: session.id })
    setFlagReason('talking')
    setFlagNote('')
    setError('')
  }
  async function setTreatHold(student: Student, record: ShachrisRecord, withheld: boolean, reason: 'talking' | 'not_davening' | 'other' | null, note: string) {
    const setHold = backend.setShachrisTreatHold
    if (!session || !setHold || liveActionsLocked) return false
    const saved = await runAttendanceAction(() => setHold({ sessionId: session.id, studentId: record.student_id, revision: record.revision, withheld, reason, note, actorName }), withheld ? `${student.name}: no treat flagged.` : `${student.name}: flag cleared.`)
    return Boolean(saved)
  }
  async function undoLeave(student: Student, record: ShachrisRecord) {
const undo = backend.undoShachrisLeave
if (!session || !undo || liveActionsLocked || !today) return
await runAttendanceAction(() => undo({ sessionId: session.id, studentId: record.student_id, revision: record.revision, actorName }), `${student.name}: departure undone. Back In Shul.`)
}
async function submitTreatFlag() {
    if (!flagging || flagging.sessionId !== session?.id) return
    if (flagReason === 'other' && !flagNote.trim()) return
    if (await setTreatHold(flagging.student, flagging.record, true, flagReason, flagNote)) setFlagging(null)
  }
  function treatGroups() {
    const nameById = new Map(activeStudents.map(student => [Number(student.id), String(student.name || '')]))
    const mine = records.filter(record => nameById.has(record.student_id))
    const attended = (record: ShachrisRecord) => record.presence === 'present' || record.presence === 'left'
    const byName = (left: ShachrisRecord, right: ShachrisRecord) => String(nameById.get(left.student_id)).localeCompare(String(nameById.get(right.student_id)))
    return {
      nameById,
      held: mine.filter(record => attended(record) && record.treat_withheld).sort(byName),
      earned: mine.filter(record => attended(record) && !record.treat_withheld && record.personally_cleared_at).sort(byName),
      pending: mine.filter(record => attended(record) && !record.treat_withheld && !record.personally_cleared_at).sort(byName),
    }
  }
  function printTreatList() {
  const groups = treatGroups()
  const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const names = (list: ShachrisRecord[]) => list.map(record => esc(String(groups.nameById.get(record.student_id))))
  const earned = names(groups.earned)
  const pending = names(groups.pending)
  const w = window.open('', '_blank')
  if (!w) return
  w.document.write(`<html><head><title>Treat list</title><style>body{font-family:system-ui,sans-serif;padding:24px}ul{list-style:none;padding:0}li{margin:10px 0;font-size:18px;display:flex;align-items:center;gap:12px}.box{display:inline-block;width:20px;height:20px;border:2px solid #000;border-radius:3px}</style></head><body><h2>Treat list - ${esc(date)}</h2><ul>${earned.map(name => `<li><span class="box"></span>${name}</li>`).join('')}</ul>${pending.length ? `<h3>Not confirmed yet</h3><ul>${pending.map(name => `<li>${name}</li>`).join('')}</ul>` : ''}</body></html>`)
  w.document.close()
  w.print()
}

  async function markCommunalMilestone(milestoneId: string) {
    if (!session || liveActionsLocked || busyRef.current) return
    busyRef.current = true
    setSaving(true)
    setError('')
    try {
      const result = await markShachrisMilestone(session.id, milestoneId, actorName)
      setSession(result.session)
      setRecords(result.records)
      setStatus(result.alreadyMarked ? 'Milestone was already recorded.' : 'Communal milestone marked. Individual checks remain separate.')
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      busyRef.current = false
      setSaving(false)
    }
  }

  async function endLiveSession() {
    const endSession = backend.endShachrisLiveSession
    if (!endSession || !session?.started_at || finishedAt || locked || busyRef.current) return
    const unmarked = records.filter(record => record.presence === 'unmarked').length
    if (unmarked && !window.confirm(`${unmarked} student${unmarked === 1 ? ' is' : 's are'} still Not Marked. End Live Session anyway? You can still edit afterward.`)) return
    busyRef.current = true
    setSaving(true)
    setError('')
    setStatus('')
    try {
      setSession(await endSession(session.id, actorName))
      setStatus('Live session ended. Live actions are disabled; correction and history tools remain available.')
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      busyRef.current = false
      setSaving(false)
    }
  }

  async function reopenLiveSession() {
    const reopenSession = backend.reopenShachrisLiveSession
    if (!reopenSession || !session || !finishedAt || locked || busyRef.current || !reopenReason.trim() || !reopenConfirmed) return
    busyRef.current = true
    setSaving(true)
    setError('')
    try {
      setSession(await reopenSession({ sessionId: session.id, expectedEnd: finishedAt, reason: reopenReason, actorName, confirmed: reopenConfirmed }))
      setReopening(false)
      setStatus('Same live session reopened. Existing attendance and history preserved.')
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      busyRef.current = false
      setSaving(false)
    }
  }

  async function saveStayRequirement(mode: 'manual' | 'default') {
    if (!editingStayStudent || !session || locked || busyRef.current || !today) return
    const record = records.find(entry => entry.student_id === Number(editingStayStudent.id))
    if (!record) return
    busyRef.current = true
    setSaving(true)
    setError('')
    setStayHistoryError('')
    try {
      const changed = await saveShachrisStayRequirement({ studentId: record.student_id, mode, requiredUntil: mode === 'manual' ? stayRequirementId : null, reason: stayReason, actorName, session, revision: record.revision, duration: stayDuration })
      setRecords(previous => previous.map(entry => entry.student_id === record.student_id ? changed.record : entry))
      setStayHistory(previous => [changed.assignment, ...previous])
      setStatus(stayDuration === 'today' ? 'Stay requirement saved for today only.' : 'Stay requirement saved for today and future.')
      setStayReason('')
    } catch (caught) {
      setStayHistoryError(errorMessage(caught))
    } finally {
      busyRef.current = false
      setSaving(false)
    }
  }

  function openStayRequirement(student: Student, record: ShachrisRecord) {
    setStayHistory([])
    setStayHistoryError('')
    setStayHistoryLoading(true)
    setStayRequirementId(record.stay_requirement.requiredUntil || session?.config.stayRules.find(rule => rule.age === record.stay_requirement.age)?.milestoneId || 'shemoneh-esrei')
    setStayReason('')
    setStayDuration('today')
    setEditingStayStudent(student)
  }

  function openExpectation(student: Student, record: ShachrisRecord) {
    setHistory([])
    setHistoryError('')
    setHistoryLoading(true)
    setError('')
    setEditingStudent(student)
    setMilestoneId(record.expectation.milestoneId)
    setRequiredIds([...record.expectation.sectionIds])
    setReason('')
    setDuration('today')
  }

  async function changeExpectation(mode: 'manual' | 'default') {
    if (!editingStudent || !session || locked || busyRef.current || !today) return
    const record = records.find(entry => entry.student_id === Number(editingStudent.id))
    if (!record) return
    busyRef.current = true
    setSaving(true)
    setError('')
    try {
      const changed = await saveShachrisExpectation({ studentId: record.student_id, mode, milestoneId, sectionIds: requiredIds, reason, actorName, session, revision: record.revision, duration })
      setRecords(previous => previous.map(entry => entry.student_id === record.student_id ? changed.record : entry))
      setHistory(previous => [changed.assignment, ...previous])
      setMilestoneId(changed.record.expectation.milestoneId)
      setRequiredIds([...changed.record.expectation.sectionIds])
      setStatus(duration === 'today' ? 'Expectation saved for today only' : 'Expectation saved for today and future sessions')
      setReason('')
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      busyRef.current = false
      setSaving(false)
    }
  }

  const currentRecord = records.find(record => record.student_id === Number(editingStudent?.id))
  const currentStayRecord = records.find(record => record.student_id === Number(editingStayStudent?.id))
  const currentLateRecord = records.find(record => record.student_id === Number(editingLateStudent?.id))
  function openLateReason(student: Student, record: ShachrisRecord) {
    setEditingLateStudent(student)
    setLateReason(record.late_reason || 'no_reason')
    setLateReasonNote(record.late_reason_note || '')
    setLateExcused(Boolean(record.late_excused))
    setError('')
  }
  async function recordStudentEvent(student: Student, record: ShachrisRecord, eventType: 'arrival' | 'left' | 'returned', permission?: 'with' | 'without') {
    if (!session || !today) return
    const saved = await runAttendanceAction(() => recordShachrisPresenceEvent({ sessionId: session.id, studentId: record.student_id, eventType, permission, actorName }), eventType === 'left' ? 'Departure recorded.' : eventType === 'returned' ? 'Return recorded.' : 'Arrival recorded.')
    if (eventType === 'arrival' && saved?.[0] && isShachrisLate(session.started_at, saved[0].arrival_at, graceMinutes)) openLateReason(student, saved[0])
  }
  async function saveLateReason() {
    if (!session || !currentLateRecord || !today) return
    const saved = await runRecordEdit(() => backend.saveShachrisLateReason({ sessionId: session.id, studentId: currentLateRecord.student_id, reason: lateReason, note: lateReasonNote, excused: lateReason === 'excused' || lateReason === 'transportation' || lateExcused, actorName, revision: currentLateRecord.revision }), 'Late reason saved.')
    if (saved) setEditingLateStudent(null)
  }
  async function openStartCorrection() {
    if (!session || !session.started_at && !backend.supportsSessionRestart || locked || !canCorrectStart || !today) return
    setCorrectingStart(true)
    setStartCorrection(null)
    setCorrectionReason('')
    setCorrectionConfirmed(false)
    const parsed = new Date(session.started_at || Date.now())
    setCorrectedStart(`${date}T${String(parsed.getHours()).padStart(2, '0')}:${String(parsed.getMinutes()).padStart(2, '0')}:${String(parsed.getSeconds()).padStart(2, '0')}`)
    setError('')
    try {
      const state = await backend.loadShachrisStartCorrectionState(session.id)
      setStartCorrection(state)
      setCorrectionMode(!session.started_at ? 'restart' : state.hasActivity ? 'correct' : 'reset')
    } catch (caught) { setError(errorMessage(caught)) }
  }
  async function applyStartCorrection() {
    if (!session || !session.started_at && correctionMode !== 'restart' || locked || !canCorrectStart || !today || !correctionConfirmed || !correctionReason.trim() || busyRef.current) return
    busyRef.current = true
    setSaving(true)
    setError('')
    try {
      const result = await backend.correctShachrisStart({ sessionId: session.id, mode: correctionMode, newStart: correctionMode === 'correct' ? new Date(correctedStart).toISOString() : null, expectedStart: session.started_at, reason: correctionReason, actorName, confirmed: correctionConfirmed })
      setSession(result.session)
      setRecords(result.records)
      setCorrectingStart(false)
      setStatus(correctionMode === 'restart' ? "Today's session restarted. Previous session and audit retained." : correctionMode === 'reset' ? 'Empty Hodu start reset. Audit retained.' : 'Hodu start corrected. Attendance and audit retained.')
    } catch (caught) { setError(errorMessage(caught)) }
    finally { busyRef.current = false; setSaving(false) }
  }
  const config = session?.config
  const selectedMilestoneIndex = config?.milestones.findIndex(milestone => milestone.id === milestoneId) ?? -1
  function selectMilestone(id: string) {
    setMilestoneId(id)
    setRequiredIds([...(config?.milestones.find(milestone => milestone.id === id)?.sectionIds || [])])
  }

  return <div className="shachris sh-live-screen">
    <header className="shachris-heading sh-live-heading">
      <div>{onClose && <button className="sh-back" disabled={saving} onClick={onClose}><ArrowLeft size={16} /> School Day</button>}<h1>Shachris Attendance</h1><span className="sh-subtitle">{view === 'weekly' ? 'Weekly Record / History' : 'Daily Live Session'}</span></div>
      <div className="sh-heading-actions"><label className="sh-date-control"><span>Date</span><input type="date" aria-label="Session date" value={date} max={localDateKey()} disabled={liveOnly || saving || loading || view !== 'live'} onChange={event => { if (event.target.value) { setDate(event.target.value); setEditingStudent(null); setEditingStayStudent(null) } }} /></label><span role="status" className="sh-save-status">{view === 'weekly' ? 'Read only' : loading ? 'Loading...' : saving ? 'Saving...' : status || (canEdit ? 'Ready' : 'View only')}</span><button className="sh-icon" title="Reload saved session" aria-label="Reload saved session" disabled={saving || loading || view !== 'live'} onClick={() => setReload(value => value + 1)}><RefreshCw size={18} /></button>{!liveOnly && <button className={view === 'settings' ? 'sh-button active' : 'sh-button'} disabled={saving || loading || !settings} onClick={() => setView(view === 'settings' ? 'live' : 'settings')}>{view === 'settings' ? <Users size={17} /> : <Settings2 size={17} />}{view === 'settings' ? 'Live Session' : 'Rules & Settings'}</button>}</div>
    </header>
    {!liveOnly && backend.loadShachrisHistory && <nav className="sh-week-controls" aria-label="Shachris views">{(['live', 'weekly'] as const).map(tab => <button key={tab} className={`sh-button ${view === tab ? 'active' : ''}`} aria-pressed={view === tab} disabled={saving || !settings} onClick={() => setView(tab)}>{tab === 'live' ? 'Live Session' : 'Weekly Record / History'}</button>)}</nav>}
    {error && <div className="sh-error" role="alert">{error}</div>}
    {view === 'live' && canCorrectStart && today && session && (session.started_at || backend.supportsSessionRestart) && <button className="sh-adjust" disabled={locked} onClick={() => void openStartCorrection()}><RotateCcw size={14} />{session.started_at ? 'Correct Hodu Start' : 'Session Corrections'}</button>}
    {!liveOnly && view === 'weekly' && settings && backend.loadShachrisHistory ? <ShachrisWeeklyRecord loadHistory={backend.loadShachrisHistory} saveDay={backend.saveShachrisHistoricalDay} loadAudit={backend.loadShachrisDayAudit} loadDecisions={backend.loadShachrisWeeklyDecisions} saveDecision={backend.saveShachrisWeeklyDecision} canEdit={canEdit} actorName={actorName} settings={settings} students={activeStudents} /> : !liveOnly && view === 'settings' && settings ? <ShachrisSettingsEditor key={settings.revision} settings={settings} canEdit={canManage} enableWeekly={Boolean(backend.loadShachrisHistory)} saveSettings={backend.saveShachrisSettings} onSaved={saved => { setSettings(saved); setStatus('Shachris settings saved.') }} /> : <>
      <div className="sh-live-filters"><label>Roster<select aria-label="Class or group" value={scope} disabled={saving} onChange={event => setScope(event.target.value)}><option value="all">Entire roster</option><option value="class:yk-b">7th Grade</option><option value="class:yk-a">8th Grade</option></select></label><label className="sh-search"><span>Search students</span><input type="search" aria-label="Find student" placeholder="Search students..." value={search} disabled={saving} onChange={event => setSearch(event.target.value)} /></label></div>
      <section className="sh-communal-milestones" aria-label="Communal Shachris milestones">
        <div className={`sh-communal-milestone sh-hodu ${session?.started_at ? 'complete' : ''}`}><div><span className="sh-milestone-dot">{session?.started_at ? <Check size={16} /> : <AlarmClock size={17} />}</span><strong>Start Hodu</strong></div>{session?.started_at ? <time>{formatTime(session.started_at)}</time> : <button className="sh-start-hodu" disabled={liveActionsLocked || !today} onClick={() => void startSession()}>Start Session</button>}</div>
        {(config?.stayMilestones || []).filter(milestone => milestone.id !== 'hodu').map(milestone => {
          const markedAt = session?.milestone_times?.[milestone.id]
          const previousId = milestone.order === 1 ? 'hodu' : config?.stayMilestones.find(entry => entry.order === milestone.order - 1)?.id
          const ready = Boolean(session?.started_at && previousId && session.milestone_times?.[previousId])
          return <div key={milestone.id} className={`sh-communal-milestone ${markedAt ? 'complete' : ''} ${ready && !markedAt ? 'next' : ''}`}>
            <div><span className="sh-milestone-dot">{markedAt ? <Check size={16} /> : <Clock3 size={17} />}</span><strong>{milestone.id === 'end-davening' ? 'Finish Davening' : milestone.label}</strong></div>
            {markedAt ? <time>{formatTime(markedAt)}</time> : <button className={`sh-mark-milestone${milestone.id === 'end-davening' ? ' sh-finish-davening' : ''}`} disabled={liveActionsLocked || !today || !ready} onClick={() => void markCommunalMilestone(milestone.id)}>{milestone.id === 'end-davening' ? <><CircleCheck size={14} /> Finish Davening</> : 'Mark Now'}</button>}
          </div>
        })}
      </section>
      <div className="sh-live-stats">
        {[
          { label: 'In Shul', value: visibleRecords.filter(record => record.presence === 'present').length, detail: `of ${visibleRecords.length} students`, tone: 'green', icon: <Users size={21} /> },
          { label: 'Late', value: visibleRecords.filter(record => isShachrisLate(session?.started_at, record.arrival_at, graceMinutes)).length, detail: `${visibleRecords.filter(record => isShachrisLate(session?.started_at, record.arrival_at, graceMinutes) && record.late_excused).length} excused`, tone: 'amber', icon: <Clock3 size={21} /> },
          { label: 'Out / Left', value: visibleRecords.filter(record => record.presence === 'left').length, detail: 'currently out', tone: 'red', icon: <LogOut size={21} /> },
          { label: 'Met Requirement', value: visibleRecords.filter(record => record.personally_cleared_at).length, detail: 'personally confirmed', tone: 'green', icon: <CircleCheck size={21} /> },
          { label: 'Ready for Check', value: visibleRecords.filter(record => isShachrisReadyForCheck(record, session?.milestone_times || {})).length, detail: 'awaiting personal clearance', tone: 'blue', icon: <CheckCheck size={21} /> },
          { label: 'Need Attention', value: visibleRecords.filter(record => needsShachrisAttention(record, session?.started_at, graceMinutes)).length, detail: 'unmarked, unexcused, or out', tone: 'orange', icon: <CircleAlert size={21} /> },
        ].map(stat => <div className={`sh-live-stat ${stat.tone}`} key={stat.label}><span className="sh-stat-icon">{stat.icon}</span><div><strong>{stat.value}</strong><b>{stat.label}</b><small>{stat.detail}</small></div></div>)}
      </div>
      <div className="sh-live-toolbar"><strong>{visibleRecords.length} students</strong><button type="button" className="sh-button" onClick={() => setShowTreatList(true)}><Gift size={15} /> Treat list</button><button className="sh-button sh-primary" disabled={liveActionsLocked || !today || !session?.started_at || !visibleRecords.some(record => !record.arrival_at && record.presence === 'unmarked')} onClick={() => void bulkArriveAtStart()}><Users size={16} /> Mark Visible In Shul at Hodu</button>{finishedAt ? <><span className="sh-save-status">Live session ended <time>{formatTime(finishedAt)}</time>.</span>{backend.reopenShachrisLiveSession && today && !session?.voided_at && canEdit && <button className="sh-button" disabled={locked} onClick={() => { setReopenReason(''); setReopenConfirmed(false); setReopening(true) }}><RotateCcw size={16} /> Reopen Live Session</button>}</> : backend.endShachrisLiveSession && <button className="sh-button" disabled={locked || !today || !session?.started_at} onClick={() => void endLiveSession()}><CircleCheck size={16} /> End Live Session</button>}</div>
      <details className="sh-progress-bulk"><summary><CheckCheck size={15} /> Davening Progress Tools <span>Secondary checklist actions</span></summary><div><strong>{visibleRecords.length} visible students</strong><button className="sh-button" disabled={locked || !presentRequirements.length} onClick={() => void updateRecords(presentRequirements)}><CheckCheck size={16} /> Complete Present Sections</button><select aria-label="Set rating for visible students" disabled={locked || !visibleRecords.length} value="" onChange={event => { const rating = event.target.value; void updateRecords(visibleRecords.map(record => ({ ...record, rating_id: rating }))) }}><option value="" disabled>Rate visible students</option>{config?.ratings.map(rating => <option key={rating.id} value={rating.id}>{rating.label}</option>)}</select></div></details>
      <div className="sh-live-grid" aria-busy={saving || loading}>
        {visibleStudents.map(student => {
          const record = records.find(entry => entry.student_id === Number(student.id))
          if (!record || !config) return null
          const age = record.stay_requirement.age ?? student.age ?? null
          const openLeave = latestOpenShachrisLeave(record.leave_intervals)
          const lateMinutes = record.late_minutes ?? calculateShachrisMinutesLate(session?.started_at, record.arrival_at, graceMinutes)
          const late = isShachrisLate(session?.started_at, record.arrival_at, graceMinutes)
          const readyForCheck = isShachrisReadyForCheck(record, session?.milestone_times || {})
          const extraSeconds = calculateShachrisExtraSeconds(record, clockNow, timerEnd)
          const minutesOut = calculateShachrisMinutesOut(record.leave_intervals, clockNow, timerEnd)
          const lastReturnedLeave = [...record.leave_intervals].reverse().find(interval => interval.returnedAt !== null)
          const totalOutClass = record.leave_intervals.some(interval => interval.permission === 'without') ? 'sh-out-unpermitted' : ''
          const next = nextShachrisSection(config, record.expectation)
          const manualUntil = record.stay_requirement.source === 'manual' ? record.stay_requirement.duration === 'today' ? 'Today only' : 'Today and future' : ''
          const recordEvent = (eventType: 'arrival' | 'left' | 'returned', permission?: 'with' | 'without') => void recordStudentEvent(student, record, eventType, permission)
          return <article key={student.id} className="sh-live-card">
            <header className="sh-live-card-head"><span className="sh-student-avatar">{String(student.name || '?').split(/\s+/).map(part => part[0]).slice(0, 2).join('').toUpperCase()}</span><div className="sh-card-name"><strong>{student.name}</strong><span>{age === null ? 'Age not set' : `Age ${age}`}{record.stay_requirement.source === 'unassigned' ? ' · Requirement not set' : ''}</span></div><span className={`sh-presence-badge ${record.presence} ${record.absence_status === 'excused' ? 'excused' : ''}`}>{shachrisPresenceLabel(record)}</span></header>
            <div className="sh-stay-requirement"><span>Required until</span><strong>{record.stay_requirement.label}</strong>{record.stay_requirement.source === 'manual' && <small>{manualUntil} · Manual</small>}<button className="sh-adjust" disabled={saving || !today || Boolean(record.personally_cleared_at)} onClick={() => openStayRequirement(student, record)}><SlidersHorizontal size={14} /> Change requirement</button></div>
            <div className="sh-card-attendance"><div className="sh-arrival-row"><Clock3 size={15} /><span>Arrived</span><strong>{formatTime(record.arrival_at)}</strong>{lateMinutes !== null && <b className={late ? `sh-late-pill ${record.late_excused || record.late_reason === 'transportation' ? 'excused' : ''}` : 'sh-present-pill'}>{late ? `${lateMinutes || '<1'} min late${record.late_excused ? ' - Excused' : ''}` : 'On time'}</b>}</div>
            {backend.undoShachrisArrival && canEdit && today && session?.started_at && !finishedAt && record.presence === 'present' && record.arrival_at && <button className="sh-button" disabled={liveActionsLocked} onClick={() => { setUndoingArrival({ student, record, sessionId: session.id }); setArrivalCorrectionReason(''); setArrivalCorrectionConfirmed(false) }}><RotateCcw size={15} /> Undo Arrival</button>}
            {late && <div className="sh-late-reason-row"><span>{record.late_reason === 'transportation' ? 'Transportation' : record.late_reason === 'excused' ? 'Excused' : record.late_reason === 'other' ? record.late_reason_note || 'Other' : 'No Reason'}</span><button className="sh-adjust" disabled={locked || !today} onClick={() => openLateReason(student, record)}><SlidersHorizontal size={13} /> Late reason</button></div>}
            {!record.arrival_at && record.presence !== 'left' && <label className="sh-nonattendance">Status<select aria-label={`${student.name}: Shul status`} value={record.presence === 'unmarked' ? 'unmarked' : record.absence_status || 'absent'} disabled={liveActionsLocked || !today || !session?.started_at} onChange={event => session && void runAttendanceAction(() => backend.setShachrisAbsence({ sessionId: session.id, studentId: record.student_id, status: event.target.value as NonNullable<ShachrisRecord['absence_status']> | 'unmarked', actorName, revision: record.revision }), 'Shul status saved.')}><option value="unmarked">Not Marked</option><option value="absent">Absent</option><option value="excused">Excused from Shul</option><option value="not_in_shul">Not in Shul</option></select></label>}
            </div>
            {record.presence === 'left' && openLeave && <div className={`sh-current-leave ${openLeave.permission === 'without' ? 'without' : 'with'}`}><LogOut size={15} /><span>Left {formatTime(openLeave.leftAt)}</span><b>{openLeave.permission === 'with' ? 'With permission' : 'Without permission'}</b><strong className={totalOutClass}>{formatMinutes(minutesOut)} total out</strong>{backend.undoShachrisLeave && <button type="button" className="sh-treat-clear" disabled={liveActionsLocked || !today} onClick={() => void undoLeave(student, record)}>Undo</button>}</div>}
            {record.presence === 'left' && !openLeave && <div className="sh-current-leave unknown"><LogOut size={15} /><span>Currently out</span><b>Departure time / permission not recorded</b><strong className={totalOutClass}>{formatMinutes(minutesOut)} total out</strong></div>}
            {record.last_return_at && <div className={`sh-return-row ${lastReturnedLeave?.permission === 'without' ? 'without' : lastReturnedLeave ? 'with' : ''}`}><RotateCcw size={14} /><span>Last returned</span><strong>{formatTime(record.last_return_at)}</strong><span className={totalOutClass}>Total out {formatMinutes(minutesOut)}</span></div>}
            <div className={`sh-requirement-result ${record.personally_cleared_at ? 'met' : readyForCheck ? 'ready' : 'pending'}`}>
              {record.personally_cleared_at ? <><CircleCheck size={18} /><div><strong>Requirement Met</strong><span>Cleared by {record.personally_cleared_by_name} - {formatTime(record.personally_cleared_at)}</span></div></> : readyForCheck ? <><CheckCheck size={18} /><div><strong>Ready for Check</strong><span>Awaiting personal clearance</span></div></> : record.stay_requirement.requiredUntil ? <><Clock3 size={18} /><div><strong>{record.presence === 'present' ? 'On Track' : record.presence === 'left' ? 'Awaiting Return' : shachrisPresenceLabel(record)}</strong><span>Personal check after {record.stay_requirement.label}</span></div></> : <><CircleAlert size={18} /><div><strong>Requirement Needs Review</strong><span>Set a manual stay requirement for this age</span></div></>}
            </div>
            {!record.personally_cleared_at && record.requirement_result !== 'pending' && <small className="sh-legacy-result">Earlier automatic result: {record.requirement_result === 'met' ? 'Met' : 'Not Met'}; no personal clearance recorded.</small>}
            {readyForCheck && <button className="sh-button sh-primary sh-clearance-button" disabled={liveActionsLocked || !today} onClick={() => session && void runAttendanceAction(() => backend.confirmShachrisClearance({ sessionId: session.id, studentId: record.student_id, actorName, revision: record.revision }), 'Personal completion confirmed.')}><CircleCheck size={16} /> Confirm Completion</button>}
            {(record.stayed_beyond_required || extraSeconds > 0) && <div className="sh-extra-stay"><Star size={15} /><strong>Extra Stay</strong><span>{extraSeconds >= 60 ? `${Math.floor(extraSeconds / 60)} min` : '<1 min'} after clearance</span></div>}
            <div className="sh-live-actions">
              {record.presence === 'left' ? <button className="sh-button sh-return-button" disabled={liveActionsLocked || !today || !session?.started_at} onClick={() => recordEvent('returned')}><RotateCcw size={16} /> Returned</button> : record.presence !== 'present' ? <button className="sh-button sh-arrive-button" disabled={liveActionsLocked || !today || !session?.started_at} onClick={() => recordEvent('arrival')}><LogIn size={16} /> In Shul / Arrived</button> : <><button className="sh-button sh-leave-permitted" disabled={liveActionsLocked || !today} onClick={() => recordEvent('left', 'with')}><LogOut size={15} /> Left With Permission</button><button className="sh-button sh-leave-unpermitted" disabled={liveActionsLocked || !today} onClick={() => recordEvent('left', 'without')}><LogOut size={15} /> Left Without Permission</button></>}
            </div>
            {(record.presence === 'present' || record.presence === 'left') && (backend.setShachrisTreatHold || record.treat_withheld) && (
              <div className={`sh-treat-row${record.treat_withheld ? ' withheld' : ''}`}>
                {record.treat_withheld ? (
                  <>
                    <span className="sh-treat-flag"><Flag size={14} /> No treat today - {treatReasonText(record)}</span>
                    <button type="button" className="sh-treat-clear" disabled={liveActionsLocked || !today} onClick={() => void setTreatHold(student, record, false, null, '')}>Clear</button>
                  </>
                ) : (
                  <button type="button" className="sh-button sh-treat-button" disabled={liveActionsLocked || !today} onClick={() => openTreatFlag(student, record)}><Flag size={14} /> Flag</button>
                )}
              </div>
            )}
            <details className="sh-progress-card"><summary><CheckCheck size={15} /><span>Davening Progress</span><small>Next: {next?.label || 'Checklist complete'}</small></summary><div className="sh-progress-card-body"><div className="sh-section-checks">{config.sections.map(section => <label key={section.id} className={record.expectation.sectionIds.includes(section.id) ? 'required' : 'extra'}><input type="checkbox" aria-label={`${student.name}: ${section.label}`} checked={record.said_section_ids.includes(section.id)} disabled={locked} onChange={event => void updateRecords([{ ...record, said_section_ids: event.target.checked ? [...record.said_section_ids, section.id] : record.said_section_ids.filter(id => id !== section.id) }])} />{section.label}{!record.expectation.sectionIds.includes(section.id) && <span>extra</span>}</label>)}</div><button disabled={locked || hasMetShachrisExpectation(record)} className="sh-complete" onClick={() => void updateRecords([completeShachrisExpectation(record)])}><Check size={14} />{hasMetShachrisExpectation(record) ? 'Sections complete' : 'Complete required sections'}</button><label className="sh-progress-rating">Rating<select aria-label={`${student.name}: progress rating`} value={record.rating_id} disabled={locked} onChange={event => void updateRecords([{ ...record, rating_id: event.target.value }])}><option value="">Unrated</option>{config.ratings.map(rating => <option key={rating.id} value={rating.id}>{rating.label}</option>)}</select></label><button className="sh-adjust" onClick={() => openExpectation(student, record)} disabled={saving}><SlidersHorizontal size={14} /> Progression history / edit</button></div></details>
          </article>
        })}
        {!loading && !visibleRecords.length && <div className="sh-empty">{error ? 'Session unavailable' : 'No students in this roster'}</div>}
        {loading && <div className="sh-empty">Opening session...</div>}
      </div>
    </>}
    {reopening && <div className="sh-drawer-backdrop"><section className="sh-drawer" role="dialog" aria-modal="true" aria-label="Reopen Live Session"><header><h2>Reopen Live Session</h2><button className="sh-icon" title="Close reopen confirmation" aria-label="Close reopen confirmation" disabled={saving} onClick={() => setReopening(false)}><X size={20} /></button></header><form className="sh-drawer-content" onSubmit={event => { event.preventDefault(); void reopenLiveSession() }}>
      <p>Reopen today's live session? This will restore live attendance controls so missed actions can be completed. Existing attendance/history will be preserved.</p>
      {error && <p role="alert" className="sh-error">{error}</p>}
      <label>Reopen reason<input autoFocus aria-label="Reopen reason" required maxLength={500} disabled={saving} value={reopenReason} onChange={event => setReopenReason(event.target.value)} /></label>
      <label className="sh-check-label"><input type="checkbox" disabled={saving} checked={reopenConfirmed} onChange={event => setReopenConfirmed(event.target.checked)} />Confirm reopening the same session</label>
      <div className="sh-progression-buttons"><button type="submit" className="sh-button sh-primary" disabled={locked || !finishedAt || !reopenReason.trim() || !reopenConfirmed}><RotateCcw size={16} /> Reopen Live Session</button><button type="button" className="sh-button" disabled={saving} onClick={() => setReopening(false)}>Cancel</button></div>
    </form></section></div>}
    {correctingStart && <div className="sh-drawer-backdrop"><section className="sh-drawer" role="dialog" aria-modal="true" aria-label="Correct Hodu start"><header><h2>Correct Hodu Start</h2><button className="sh-icon" title="Close start correction" aria-label="Close start correction" disabled={saving} onClick={() => setCorrectingStart(false)}><X size={20} /></button></header><div className="sh-drawer-content">
      {error && <div className="sh-error" role="alert">{error}</div>}
      {!startCorrection ? <p>Checking session activity...</p> : <>
        <label>Correction<select aria-label="Hodu correction mode" disabled={saving} value={correctionMode} onChange={event => { setCorrectionMode(event.target.value as typeof correctionMode); setCorrectionConfirmed(false) }}>
          {session?.started_at && !startCorrection.hasActivity && <option value="reset">Undo empty Start Hodu</option>}
          {session?.started_at && <option value="correct">Correct recorded start time</option>}
          {backend.supportsSessionRestart && <option value="restart">Restart Today's Session</option>}
        </select></label>
        {correctionMode === 'restart' ? <p className="sh-error">Restart replaces all of today's active Shachris attendance with a fresh, unstarted session. The previous session, records, and events will be preserved as voided history and excluded from Weekly Record and eligibility.</p> : startCorrection.hasActivity && <p className="sh-muted">Attendance or milestone activity exists. Reset is blocked; recorded actions will be retained.</p>}
        {correctionMode === 'correct' && <label>Correct start time<input type="datetime-local" step="1" aria-label="Correct Hodu start time" value={correctedStart} disabled={saving} onChange={event => setCorrectedStart(event.target.value)} /></label>}
        <label>Reason<input aria-label="Hodu correction reason" maxLength={500} value={correctionReason} disabled={saving} onChange={event => setCorrectionReason(event.target.value)} /></label>
        <label className="sh-check-label"><input type="checkbox" aria-label="Confirm Hodu correction" checked={correctionConfirmed} disabled={saving} onChange={event => setCorrectionConfirmed(event.target.checked)} />{correctionMode === 'restart' ? "Confirm restart: replace today's attendance and preserve the old session in the audit." : 'Confirm this correction; retain the audit trail'}</label>
        <button className="sh-button sh-primary" disabled={saving || !correctionConfirmed || !correctionReason.trim() || correctionMode === 'correct' && !correctedStart} onClick={() => void applyStartCorrection()}><Check size={16} />{correctionMode === 'restart' ? "Restart Today's Session" : 'Apply Correction'}</button>
        <h3>Start Audit</h3>{startCorrection.audit.map(entry => <div className="sh-history-entry" key={entry.id}><strong>{entry.action}</strong><span>{formatTime(entry.previous_start)} to {formatTime(entry.new_start)} / {entry.actor_name}</span>{entry.reason && <p>{entry.reason}</p>}<time>{new Date(entry.created_at).toLocaleString()}</time></div>)}
      </>}
    </div></section></div>}
    {undoingArrival && view === 'live' && today && canEdit && !finishedAt && session?.id === undoingArrival.sessionId && <div className="sh-drawer-backdrop"><section className="sh-drawer" role="dialog" aria-modal="true" aria-label="Undo Arrival" onKeyDown={event => { if (event.key === 'Escape' && !saving) setUndoingArrival(null) }}><header><h2>Undo Arrival: {undoingArrival.student.name}</h2><button className="sh-icon" aria-label="Close arrival correction" disabled={saving} onClick={() => setUndoingArrival(null)}><X size={20} /></button></header><form className="sh-drawer-content" onSubmit={event => { event.preventDefault(); void undoArrival() }}>
      <p>Correct an accidental arrival and restore the recorded pre-arrival Shul status. This is not a departure. Notes and progress are kept, and the correction is audited.</p>
      <p>Leave/return history or completion facts cannot be undone here. Use deliberate correction/history editing for those records.</p>
      {error && <div className="sh-error" role="alert">{error}</div>}
      <label>Correction reason<input autoFocus aria-label="Arrival correction reason" maxLength={500} value={arrivalCorrectionReason} disabled={liveActionsLocked} onChange={event => setArrivalCorrectionReason(event.target.value)} /></label>
      <label className="sh-check-label"><input type="checkbox" aria-label="Confirm accidental arrival" checked={arrivalCorrectionConfirmed} disabled={liveActionsLocked} onChange={event => setArrivalCorrectionConfirmed(event.target.checked)} />This arrival was marked by mistake</label>
      <button type="submit" className="sh-button sh-primary" disabled={liveActionsLocked || !arrivalCorrectionConfirmed || !arrivalCorrectionReason.trim()}>Confirm Undo Arrival</button>
    </form></section></div>}
    {flagging && view === 'live' && today && canEdit && !finishedAt && session?.id === flagging.sessionId && (
        <div className="sh-drawer-backdrop">
          <section className="sh-drawer" role="dialog" aria-modal="true" aria-label="Flag no treat" onKeyDown={event => { if (event.key === 'Escape' && !saving) setFlagging(null) }}>
            <header>
              <h2>No treat: {flagging.student.name}</h2>
              <button type="button" className="sh-icon" aria-label="Close flag" disabled={saving} onClick={() => setFlagging(null)}><X size={20} /></button>
            </header>
            <form className="sh-drawer-content" onSubmit={event => { event.preventDefault(); void submitTreatFlag() }}>
              <p>He stayed, but did not earn the treat. His day will no longer show green, and he will be listed under Held back in the Treat list. You can clear this later.</p>
              {error && <div className="sh-error" role="alert">{error}</div>}
              {(['talking', 'not_davening', 'other'] as const).map(reason => (
                <label key={reason} className="sh-check-label"><input type="radio" name="treat-reason" checked={flagReason === reason} disabled={saving} onChange={() => setFlagReason(reason)} />{treatReasonLabels[reason]}</label>
              ))}
              <label>Note {flagReason === 'other' ? '(required)' : '(optional)'}<input autoFocus maxLength={500} value={flagNote} disabled={saving} onChange={event => setFlagNote(event.target.value)} /></label>
              <button type="submit" className="sh-button sh-primary" disabled={saving || liveActionsLocked || (flagReason === 'other' && !flagNote.trim())}>Save flag</button>
            </form>
          </section>
        </div>
      )}
      {showTreatList && (() => {
        const groups = treatGroups()
        const nameOf = (record: ShachrisRecord) => groups.nameById.get(record.student_id)
        return (
          <div className="sh-drawer-backdrop">
            <section className="sh-drawer" role="dialog" aria-modal="true" aria-label="Treat list" onKeyDown={event => { if (event.key === 'Escape') setShowTreatList(false) }}>
              <header>
                <h2>Treat list</h2>
                <button type="button" className="sh-icon" aria-label="Close treat list" onClick={() => setShowTreatList(false)}><X size={20} /></button>
              </header>
              <div className="sh-drawer-content sh-treat-groups">
                <label className="sh-treat-hide"><input type="checkbox" checked={hideTreatReasons} onChange={event => changeHideTreatReasons(event.target.checked)} /> Hide reasons (for whoever hands out treats)</label>
<h3>Held back - no treat ({groups.held.length})</h3>
                {groups.held.length === 0 ? <p className="sh-muted">Nobody flagged.</p> : <ul>{groups.held.map(record => <li key={record.student_id}><strong>{nameOf(record)}</strong>{hideTreatReasons ? null : <> - {treatReasonText(record)}</>}</li>)}</ul>}
                <h3>Earned the treat ({groups.earned.filter(record => treatGiven.includes(record.student_id)).length} of {groups.earned.length} given)</h3>
                {groups.earned.length === 0 ? <p className="sh-muted">Nobody confirmed yet.</p> : <ul>{groups.earned.map(record => <li key={record.student_id} className={`sh-treat-item${treatGiven.includes(record.student_id) ? ' given' : ''}`}><label><input type="checkbox" checked={treatGiven.includes(record.student_id)} onChange={() => toggleTreatGiven(record.student_id)} /> {nameOf(record)}</label></li>)}</ul>}
                <h3>Not confirmed yet ({groups.pending.length})</h3>
                {groups.pending.length === 0 ? <p className="sh-muted">Everyone present is confirmed.</p> : <ul>{groups.pending.map(record => <li key={record.student_id}>{nameOf(record)}</li>)}</ul>}
                <button type="button" className="sh-button" onClick={printTreatList}>Print</button>
              </div>
            </section>
          </div>
        )
      })()}
    {editingLateStudent && currentLateRecord && <div className="sh-drawer-backdrop sh-late-backdrop"><section className="sh-drawer sh-late-dialog" role="dialog" aria-modal="true" aria-label="Late arrival reason" onKeyDown={event => { if (event.key === 'Escape' && !saving) setEditingLateStudent(null) }}><header><div><h2>{editingLateStudent.name}</h2><span>{currentLateRecord.late_minutes || '<1'} min late</span></div><button className="sh-icon" title="Close late reason" aria-label="Close late reason" disabled={saving} onClick={() => setEditingLateStudent(null)}><X size={20} /></button></header><div className="sh-drawer-content">{error && <div role="alert" className="sh-error">{error}</div>}<label>Late reason<select aria-label="Late arrival reason option" autoFocus value={lateReason} disabled={locked} onChange={event => { const value = event.target.value as typeof lateReason; setLateReason(value); setLateExcused(value === 'excused' || value === 'transportation') }}><option value="transportation">Transportation</option><option value="excused">Excused</option><option value="no_reason">No Reason</option><option value="other">Other</option></select></label>{lateReason === 'other' && <label>Other reason<input aria-label="Other late reason" maxLength={500} value={lateReasonNote} disabled={locked} onChange={event => setLateReasonNote(event.target.value)} /></label>}<label className="sh-check-label"><input type="checkbox" aria-label="Excused late arrival" checked={lateReason === 'excused' || lateExcused} disabled={locked || lateReason === 'excused' || lateReason === 'transportation' || lateReason === 'no_reason'} onChange={event => setLateExcused(event.target.checked)} />Excused</label><button className="sh-button sh-primary" disabled={locked || !today} onClick={() => void saveLateReason()}><Check size={16} /> Save Reason</button></div></section></div>}
    {editingStayStudent && currentStayRecord && config && <div className="sh-drawer-backdrop"><section className="sh-drawer" role="dialog" aria-modal="true" aria-label="Stay requirement override"><header><div><h2>{editingStayStudent.name}</h2><span>Shachris Stay Requirement</span></div><button className="sh-icon" title="Close requirement" aria-label="Close stay requirement" disabled={saving} onClick={() => setEditingStayStudent(null)}><X size={20} /></button></header><div className="sh-drawer-content">{stayHistoryError && <div role="alert" className="sh-error">{stayHistoryError}</div>}<label>Required until<select aria-label="Required until milestone" value={stayRequirementId} disabled={locked || !today} onChange={event => setStayRequirementId(event.target.value)}>{config.stayMilestones.filter(milestone => milestone.id !== 'hodu').map(milestone => <option key={milestone.id} value={milestone.id}>{milestone.label}</option>)}</select></label><fieldset><legend>Apply to</legend><label className="sh-check-label"><input type="radio" name="stay-duration" checked={stayDuration === 'today'} disabled={locked || !today} onChange={() => setStayDuration('today')} />Today only</label><label className="sh-check-label"><input type="radio" name="stay-duration" checked={stayDuration === 'future'} disabled={locked || !today} onChange={() => setStayDuration('future')} />Today and future</label></fieldset><label>Reason / Note<input aria-label="Stay requirement reason" value={stayReason} disabled={locked || !today} onChange={event => setStayReason(event.target.value)} /></label><div className="sh-progression-buttons"><button className="sh-button sh-primary" disabled={locked || !today} onClick={() => void saveStayRequirement('manual')}><Check size={16} /> Save Override</button><button className="sh-button" disabled={locked || !today} onClick={() => void saveStayRequirement('default')}><RefreshCw size={15} /> Use Age Default</button></div><h3>Requirement History</h3>{stayHistoryLoading && <p>Loading...</p>}{!stayHistoryLoading && !stayHistory.length && <p className="sh-muted">No individual stay changes yet</p>}{stayHistory.map(entry => <div className="sh-history-entry" key={entry.id}><strong>{entry.mode === 'default' ? 'Returned to age default' : config.stayMilestones.find(milestone => milestone.id === entry.required_until)?.label || entry.required_until}</strong><span>{entry.effective_date} / {entry.actor_name} / {entry.duration === 'today' ? 'Today only' : 'Today and future'}</span>{entry.reason && <p>{entry.reason}</p>}</div>)}</div></section></div>}
    {editingStudent && config && currentRecord && <div className="sh-drawer-backdrop"><section className="sh-drawer" role="dialog" aria-modal="true" aria-label="Davening Progress"><header><div><h2>{editingStudent.name}</h2><span>Secondary Davening Progress</span></div><button className="sh-icon" title="Close progress" aria-label="Close expectation" disabled={saving} onClick={() => setEditingStudent(null)}><X size={20} /></button></header>
      <div className="sh-drawer-content">{error && <div className="sh-error" role="alert">{error}</div>}<label>Current progress milestone<select aria-label="Current milestone" value={milestoneId} disabled={locked || !today} onChange={event => selectMilestone(event.target.value)}>{config.milestones.map(milestone => <option key={milestone.id} value={milestone.id}>{milestone.label}</option>)}</select></label><div className="sh-progression-buttons"><button className="sh-button" disabled={locked || !today || selectedMilestoneIndex <= 0} onClick={() => selectMilestone(config.milestones[selectedMilestoneIndex - 1].id)}><ArrowDown size={16} /> Lower</button><button className="sh-button" disabled={locked || !today || selectedMilestoneIndex >= config.milestones.length - 1} onClick={() => selectMilestone(config.milestones[selectedMilestoneIndex + 1].id)}><ArrowUp size={16} /> Advance</button></div><fieldset disabled={locked || !today}><legend>Sections required for progress</legend>{config.sections.map(section => <label className="sh-check-label" key={section.id}><input type="checkbox" checked={requiredIds.includes(section.id)} onChange={event => setRequiredIds(previous => event.target.checked ? [...previous, section.id] : previous.filter(id => id !== section.id))} />{section.label}</label>)}</fieldset><label>Reason / Note<input aria-label="Expectation change reason" value={reason} disabled={locked || !today} onChange={event => setReason(event.target.value)} /></label><fieldset disabled={locked || !today}><legend>Apply to</legend><label className="sh-check-label"><input type="radio" name="progress-duration" checked={duration === 'today'} onChange={() => setDuration('today')} />Today only</label><label className="sh-check-label"><input type="radio" name="progress-duration" checked={duration === 'future'} onChange={() => setDuration('future')} />Today and future</label></fieldset><div className="sh-progression-buttons"><button className="sh-button sh-primary" disabled={locked || !today || !requiredIds.length} onClick={() => void changeExpectation('manual')}><Check size={16} /> Save Progress Override</button><button className="sh-button" disabled={locked || !today} onClick={() => void changeExpectation('default')}><RefreshCw size={15} /> Use Progress Default</button></div>
      <h3>Progression History</h3>{historyLoading && <p>Loading...</p>}{historyError && <div role="alert" className="sh-error">{historyError}</div>}{!historyLoading && !historyError && !history.length && <p className="sh-muted">No progress changes yet</p>}{history.map(entry => <div className="sh-history-entry" key={entry.id}><strong>{entry.mode === 'default' ? 'Returned to progress default' : config.milestones.find(milestone => milestone.id === entry.milestone_id)?.label || entry.milestone_id}</strong><span>{entry.effective_date} / {entry.actor_name} / {entry.duration === 'today' ? 'Today only' : 'Today and future'}</span>{entry.reason && <p>{entry.reason}</p>}{entry.section_ids && <span>{entry.section_ids.map(id => config.sections.find(section => section.id === id)?.label || id).join(' / ')}</span>}</div>)}</div>
    </section></div>}
  </div>
}