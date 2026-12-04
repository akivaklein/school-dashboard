-- Teachers can give or take points when no class session is running.
-- These points count toward the student's total only: they carry no session or
-- interval metadata, so they never count toward interval deductions or consequences.
create or replace function public.teacher_classroom_record_points_outside_class(
  p_class_id text, p_request_id uuid, p_student_id bigint, p_points_delta integer,
  p_reason text, p_bulk_selection_size integer default 1, p_manual boolean default false,
  p_option_id uuid default null, p_option_version integer default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_manual boolean := coalesce(p_manual, false);
  v_reason text := btrim(coalesce(p_reason, ''));
  v_option public.class_behavior_options%rowtype;
  v_previous public.points_events%rowtype;
  v_result jsonb;
begin
  if auth.uid() is null or coalesce(public.dashboard_current_role(), '') not in ('teacher', 'rebbe') then
    raise exception 'An active classroom account is required.' using errcode = '42501';
  end if;
  if v_manual then
    if p_option_id is not null or (p_points_delta < 0 and v_reason = '') then
      raise exception 'A reason is required for manual subtraction.' using errcode = '22023';
    end if;
    v_reason := coalesce(nullif(v_reason, ''), 'Manual Points');
  end if;
  if p_request_id is null then raise exception 'A classroom action identifier is required.'; end if;

  select * into v_previous from public.points_events
    where metadata ? 'classroomRequestId' and metadata->>'classroomRequestId' = p_request_id::text;
  if found then
    if v_previous.student_id is distinct from p_student_id
      or v_previous.points_delta is distinct from p_points_delta
      or v_previous.reason is distinct from v_reason then
      raise exception 'This classroom action identifier is already in use.';
    end if;
    select jsonb_build_object('points_event_id', v_previous.id, 'student_id', r.student_id,
      'next_points', r.token_balance, 'next_reminders', r.reminders)
    into v_result from public.teacher_classroom_roster(p_class_id) r where r.student_id = p_student_id;
    if not found then raise exception 'Student is outside your classroom access.' using errcode = '42501'; end if;
    return v_result;
  end if;

  if p_option_id is not null then
    select * into v_option from public.class_behavior_options
      where id = p_option_id and class_id = p_class_id and enabled and archived_at is null
      for share;
    if not found or v_option.version is distinct from p_option_version
      or v_option.points is distinct from p_points_delta or v_option.label is distinct from v_reason then
      raise exception 'Behavior options changed. Reopen Class Actions and try again.' using errcode = '22023';
    end if;
  end if;

  return teacher_classroom_private.adjust_points(p_class_id, p_student_id, p_points_delta,
    v_reason, not v_manual, p_bulk_selection_size,
    jsonb_build_object('classroomRequestId', p_request_id, 'classId', p_class_id, 'outsideClass', true)
      || case when p_option_id is null then '{}'::jsonb
         else jsonb_build_object('behaviorOptionId', p_option_id, 'behaviorOptionVersion', p_option_version) end);
end
$$;

revoke all on function public.teacher_classroom_record_points_outside_class(text,uuid,bigint,integer,text,integer,boolean,uuid,integer) from public, anon;
grant execute on function public.teacher_classroom_record_points_outside_class(text,uuid,bigint,integer,text,integer,boolean,uuid,integer) to authenticated;
clear; wc -l supabase/migrations/20261204150000_classroom_points_outside_class.sql; tail -3 supabase/migrations/20261204150000_classroom_points_outside_class.sql | cut -c1-120