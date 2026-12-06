import { supabase } from '../supabaseClient'
import { calculateAge, localDateKey, validateShachrisConfig, type ShachrisAssignment, type ShachrisConfig, type ShachrisRecord, type ShachrisStayAssignment, type ShachrisHistoricalResult, type ShachrisWeeklyDecision } from '../utils/shachris'
import { isLeadershipRole } from '../utils/permissions'
import type { ShachrisBackend } from './shachrisBackend'

export type ShachrisSettings = { config: ShachrisConfig; revision: number }
export type ShachrisHistory = { sessions: ShachrisSession[]; records: ShachrisRecord[] }
export type ShachrisDayAudit = { id: string; actor_name: string; created_at: string; detail: { action?: 'undo-arrival'; reason: string; before: ShachrisRecord | null; after: ShachrisRecord } }
export type ShachrisSession = { id: string; session_date: string; config: ShachrisConfig; started_at: string | null; started_by_name: string; milestone_times: Record<string, string>; voided_at?: string | null; restarted_from?: string | null }
export type ShachrisMilestoneResult = { session: ShachrisSession; records: ShachrisRecord[]; metCount: number; notMetCount: number; alreadyMarked: boolean }
export type ShachrisStartCorrectionState = { hasActivity: boolean; audit: Array<{ id: string; action: string; previous_start: string | null; new_start: string | null; actor_name: string; reason: string; created_at: string }> }

export async function loadShachrisStartCorrectionState(sessionId: string): Promise<ShachrisStartCorrectionState> {
  const { data, error } = await supabase.rpc('shachris_start_correction_state', { p_session_id: sessionId })
  if (error) throw error
  return data as ShachrisStartCorrectionState
}

export async function correctShachrisStart(input: { sessionId: string; mode: 'reset' | 'correct' | 'restart'; newStart: string | null; expectedStart: string | null; reason: string; actorName: string; confirmed: boolean }): Promise<{ session: ShachrisSession; records: ShachrisRecord[] }> {
  const { data, error } = await supabase.rpc('shachris_correct_start', { p_session_id: input.sessionId, p_mode: input.mode, p_new_start: input.newStart, p_expected_start: input.expectedStart, p_reason: input.reason.trim(), p_actor_name: input.actorName, p_confirmed: input.confirmed })
  if (error) throw error
  return data as { session: ShachrisSession; records: ShachrisRecord[] }
}

async function updateDailyFact(input: { sessionId: string; studentId: number; actorName: string; revision: number }, action: string, detail: Record<string, unknown>): Promise<ShachrisRecord> {
  const { data, error } = await supabase.rpc('shachris_update_daily_fact', { p_session_id: input.sessionId, p_student_id: input.studentId, p_action: action, p_detail: detail, p_actor_name: input.actorName, p_record_revision: input.revision })
  if (error) throw error
  return data as ShachrisRecord
}

export function saveShachrisLateReason(input: { sessionId: string; studentId: number; reason: NonNullable<ShachrisRecord['late_reason']>; note: string; excused: boolean; actorName: string; revision: number }): Promise<ShachrisRecord> {
  return updateDailyFact(input, 'late-reason', { reason: input.reason, note: input.note.trim(), excused: input.excused })
}

export function setShachrisAbsence(input: { sessionId: string; studentId: number; status: NonNullable<ShachrisRecord['absence_status']> | 'unmarked'; actorName: string; revision: number }): Promise<ShachrisRecord> {
  return updateDailyFact(input, 'nonattendance', { status: input.status })
}

export function confirmShachrisClearance(input: { sessionId: string; studentId: number; actorName: string; revision: number }): Promise<ShachrisRecord> {
  return updateDailyFact(input, 'personal-clearance', {})
}

export async function loadShachrisSettings(): Promise<ShachrisSettings> {
  const { data, error } = await supabase.from('shachris_settings').select('config,revision').single()
  if (error) throw error
  return data as ShachrisSettings
}

export async function openShachrisSession(date: string, studentIds: number[]): Promise<{ session: ShachrisSession; records: ShachrisRecord[] }> {
  const { data, error } = await supabase.rpc('shachris_open_session', { p_date: date, p_student_ids: studentIds })
  if (error) throw error
  return data as { session: ShachrisSession; records: ShachrisRecord[] }
}

export async function loadShachrisHistory(from: string, through: string, studentIds: number[]): Promise<ShachrisHistory> {
  const { data: sessions, error: sessionError } = await supabase.from('shachris_sessions').select('*').gte('session_date', from).lte('session_date', through).is('voided_at', null).order('session_date')
  if (sessionError) throw sessionError
  if (!sessions?.length || !studentIds.length) return { sessions: (sessions || []) as ShachrisSession[], records: [] }
  const { data: records, error: recordError } = await supabase.from('shachris_student_records').select('*').in('session_id', sessions.map(session => session.id)).in('student_id', studentIds)
  if (recordError) throw recordError
  return { sessions: sessions as ShachrisSession[], records: (records || []) as ShachrisRecord[] }
}

export async function loadShachrisDayAudit(sessionId: string, studentId: number): Promise<ShachrisDayAudit[]> {
  const { data, error } = await supabase.from('shachris_events').select('id,actor_name,created_at,detail').eq('session_id', sessionId).eq('student_id', studentId).in('event_type', ['historical-day-edit', 'arrival-correction']).order('created_at', { ascending: false }).order('id', { ascending: false })
  if (error) throw error
  return (data || []) as ShachrisDayAudit[]
}

export async function saveShachrisHistoricalDay(input: { date: string; studentId: number; result: ShachrisHistoricalResult; revision: number | null; reason: string; actorName: string }): Promise<{ session: ShachrisSession; record: ShachrisRecord }> {
  if (input.date >= localDateKey()) throw new Error('Choose a previous school day.')
  const { data, error } = await supabase.rpc('shachris_save_historical_day', { p_date: input.date, p_student_id: input.studentId, p_result: input.result, p_revision: input.revision, p_reason: input.reason.trim(), p_actor_name: input.actorName })
  if (error) throw error
  return data as { session: ShachrisSession; record: ShachrisRecord }
}

export async function saveShachrisRecords(sessionId: string, records: ShachrisRecord[], actorName: string): Promise<ShachrisRecord[]> {
  if (!records.length) return []
  const { data, error } = await supabase.rpc('shachris_save_records', {
    p_session_id: sessionId,
    p_records: records.map(record => ({ student_id: record.student_id, presence: record.presence, said_section_ids: record.said_section_ids, rating_id: record.rating_id, note: record.note, revision: record.revision })),
    p_actor_name: actorName,
  })
  if (error) throw error
  return data as ShachrisRecord[]
}

export async function startShachrisSession(sessionId: string, actorName: string): Promise<ShachrisSession> {
  const { data, error } = await supabase.rpc('shachris_start_session', { p_session_id: sessionId, p_actor_name: actorName })
  if (error) throw error
  return data as ShachrisSession
}

export async function bulkArriveAtShachrisStart(sessionId: string, studentIds: number[], actorName: string): Promise<ShachrisRecord[]> {
  if (!studentIds.length) return []
  const { data, error } = await supabase.rpc('shachris_bulk_arrive_at_start', { p_session_id: sessionId, p_student_ids: studentIds, p_actor_name: actorName })
  if (error) throw error
  return data as ShachrisRecord[]
}

export async function recordShachrisPresenceEvent(input: { sessionId: string; studentId: number; eventType: 'arrival' | 'left' | 'returned'; permission?: 'with' | 'without'; actorName: string }): Promise<ShachrisRecord> {
  const { data, error } = await supabase.rpc('shachris_record_presence_event', {
    p_session_id: input.sessionId, p_student_id: input.studentId, p_event_type: input.eventType,
    p_permission: input.permission || null, p_actor_name: input.actorName,
  })
  if (error) throw error
  return data as ShachrisRecord
}

export async function markShachrisMilestone(sessionId: string, milestoneId: string, actorName: string): Promise<ShachrisMilestoneResult> {
  const { data, error } = await supabase.rpc('shachris_mark_milestone', { p_session_id: sessionId, p_milestone_id: milestoneId, p_actor_name: actorName })
  if (error) throw error
  return data as ShachrisMilestoneResult
}

export async function undoShachrisArrival(input: { sessionId: string; studentId: number; revision: number; reason: string; actorName: string; confirmed: boolean }): Promise<ShachrisRecord> {
  const { data, error } = await supabase.rpc('shachris_undo_arrival', {
    p_session_id: input.sessionId, p_student_id: input.studentId, p_revision: input.revision,
    p_reason: input.reason.trim(), p_actor_name: input.actorName, p_confirmed: input.confirmed,
  })
  if (error) throw error
  return data as ShachrisRecord
}

export async function setShachrisTreatHold(input: { sessionId: string; studentId: number; revision: number; withheld: boolean; reason: 'talking' | 'not_davening' | 'other' | null; note: string; actorName: string }): Promise<ShachrisRecord> {
  const { data, error } = await supabase.rpc('shachris_set_treat_hold', {
    p_session_id: input.sessionId, p_student_id: input.studentId, p_revision: input.revision,
    p_withheld: input.withheld, p_reason: input.reason, p_note: input.note.trim(), p_actor_name: input.actorName,
  })
  if (error) throw error
  return data as ShachrisRecord
}

export async function endShachrisLiveSession(sessionId: string, actorName: string): Promise<ShachrisSession> {
  const { data, error } = await supabase.rpc('shachris_end_live_session', { p_session_id: sessionId, p_actor_name: actorName })
  if (error) throw error
  return data as ShachrisSession
}

export async function reopenShachrisLiveSession(input: { sessionId: string; expectedEnd: string; reason: string; actorName: string; confirmed: boolean }): Promise<ShachrisSession> {
  if (!input.confirmed || !input.reason.trim()) throw new Error('Confirm reopening and enter a short reason.')
  const { data, error } = await supabase.rpc('shachris_reopen_live_session', {
    p_session_id: input.sessionId, p_expected_end: input.expectedEnd, p_reason: input.reason.trim(),
    p_actor_name: input.actorName, p_confirmed: input.confirmed,
  })
  if (error) throw error
  return data as ShachrisSession
}

export async function loadShachrisWeeklyDecisions(weekStart: string, studentIds: number[]): Promise<ShachrisWeeklyDecision[]> {
  if (!studentIds.length) return []
  const { data, error } = await supabase.from('shachris_weekly_decisions').select('*').eq('week_start', weekStart).in('student_id', studentIds).order('sequence', { ascending: false })
  if (error) throw error
  return (data || []) as ShachrisWeeklyDecision[]
}

export async function saveShachrisWeeklyDecision(input: { weekStart: string; studentId: number; decision: ShachrisWeeklyDecision['decision']; expectedId: string | null; reason: string; actorName: string }): Promise<ShachrisWeeklyDecision> {
  if (!input.reason.trim()) throw new Error('Enter a short decision reason.')
  const { data, error } = await supabase.rpc('shachris_save_weekly_decision', {
    p_week_start: input.weekStart, p_student_id: input.studentId, p_decision: input.decision,
    p_expected_id: input.expectedId, p_reason: input.reason.trim(), p_actor_name: input.actorName,
  })
  if (error) throw error
  return data as ShachrisWeeklyDecision
}

export async function saveShachrisExpectation(input: {
  studentId: number; mode: 'manual' | 'default'; milestoneId: string; sectionIds: string[] | null;
  reason: string; actorName: string; session: ShachrisSession; revision: number; duration: 'today' | 'future';
}): Promise<{ assignment: ShachrisAssignment; record: ShachrisRecord }> {
  if (input.session.session_date !== localDateKey()) throw new Error('Progression changes are available for today only. Historical expectations stay unchanged.')
  const { data, error } = await supabase.rpc('shachris_set_expectation', {
    p_student_id: input.studentId, p_mode: input.mode, p_milestone_id: input.milestoneId,
    p_section_ids: input.sectionIds, p_reason: input.reason.trim(), p_actor_name: input.actorName,
    p_effective_date: input.session.session_date, p_session_id: input.session.id, p_record_revision: input.revision,
    p_duration: input.duration,
  })
  if (error) throw error
  return data as { assignment: ShachrisAssignment; record: ShachrisRecord }
}

export async function loadShachrisProgression(studentId: number): Promise<ShachrisAssignment[]> {
  const { data, error } = await supabase.from('shachris_expectations').select('*').eq('student_id', studentId).order('effective_date', { ascending: false }).order('created_at', { ascending: false })
  if (error) throw error
  return (data || []) as ShachrisAssignment[]
}

export async function loadShachrisStayHistory(studentId: number): Promise<ShachrisStayAssignment[]> {
  const { data, error } = await supabase.from('shachris_stay_expectations').select('*').eq('student_id', studentId).order('effective_date', { ascending: false }).order('created_at', { ascending: false })
  if (error) throw error
  return (data || []) as ShachrisStayAssignment[]
}

export async function saveShachrisStayRequirement(input: {
  studentId: number; mode: 'manual' | 'default'; requiredUntil: string | null;
  reason: string; actorName: string; session: ShachrisSession; revision: number; duration: 'today' | 'future';
}): Promise<{ assignment: ShachrisStayAssignment; record: ShachrisRecord }> {
  if (input.session.session_date !== localDateKey()) throw new Error('Stay requirements can only be changed for today. Historical sessions are unchanged.')
  const { data, error } = await supabase.rpc('shachris_set_stay_requirement', {
    p_student_id: input.studentId, p_mode: input.mode, p_required_until: input.requiredUntil,
    p_reason: input.reason.trim(), p_actor_name: input.actorName, p_effective_date: input.session.session_date,
    p_session_id: input.session.id, p_record_revision: input.revision, p_duration: input.duration,
  })
  if (error) throw error
  return data as { assignment: ShachrisStayAssignment; record: ShachrisRecord }
}

export async function saveShachrisSettings(settings: ShachrisSettings): Promise<ShachrisSettings> {
  const validation = validateShachrisConfig(settings.config)
  if (validation) throw new Error(validation)
  const { data, error } = await supabase.rpc('shachris_save_settings', { p_config: settings.config, p_revision: settings.revision })
  if (error) throw error
  return data as ShachrisSettings
}

export async function saveStudentDob(studentId: number | string, dob: string | null): Promise<void> {
  if (dob && calculateAge(dob) === null) throw new Error('Enter a valid date of birth that is not in the future.')
  const { data, error } = await supabase.from('students').update({ date_of_birth: dob }).eq('id', studentId).select('id,date_of_birth').single()
  if (error) throw error
  if (data.date_of_birth !== dob) throw new Error('The date of birth was not saved. Reload and try again.')
}

export const secureShachrisBackend: ShachrisBackend = {
  supportsSessionRestart: true,
  reopenShachrisLiveSession, loadShachrisWeeklyDecisions, saveShachrisWeeklyDecision,
  saveShachrisHistoricalDay, loadShachrisDayAudit,
  loadShachrisHistory,
  loadShachrisSettings, openShachrisSession, saveShachrisRecords, startShachrisSession,
  bulkArriveAtShachrisStart, recordShachrisPresenceEvent, markShachrisMilestone, endShachrisLiveSession, undoShachrisArrival, setShachrisTreatHold, undoShachrisLeave,
  saveShachrisExpectation, loadShachrisProgression, loadShachrisStayHistory,
  saveShachrisStayRequirement, saveShachrisSettings,
  saveShachrisLateReason, setShachrisAbsence, confirmShachrisClearance,
  loadShachrisStartCorrectionState, correctShachrisStart,
  async loadAccess(role) {
    const { data, error } = await supabase.rpc('dashboard_current_permissions')
    if (error) throw error
    const ranks = ['none', 'view', 'add', 'edit', 'delete']
    return {
      canEdit: ranks.indexOf(String(data?.attendance)) >= 3,
      canManage: isLeadershipRole(role) && ranks.indexOf(String(data?.setup)) >= 3,
      canCorrectStart: ranks.indexOf(String(data?.attendance)) >= 3,
    }
  },
}
export async function undoShachrisLeave(input: { sessionId: string; studentId: number; revision: number; actorName: string }): Promise<ShachrisRecord> {
  const { data, error } = await supabase.rpc('shachris_undo_leave', {
    p_session_id: input.sessionId, p_student_id: input.studentId, p_revision: input.revision, p_actor_name: input.actorName,
  })
  if (error) throw error
  return data as ShachrisRecord
}
