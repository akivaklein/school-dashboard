-- Undo for classroom points: the database guard blocks point writes that are not registered
-- as a classroom adjustment, so the reversal must register one. Also adds undo outside a running class.

-- Lets a teacher undo points they gave outside a running class.
create or replace function public.teacher_classroom_undo_points_outside_class(
  p_class_id text, p_points_event_id bigint
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_event public.points_events%rowtype;
  v_result jsonb;
begin
  if auth.uid() is null or coalesce(public.dashboard_current_role(), '') not in ('teacher', 'rebbe') then
    raise exception 'An active classroom account is required.' using errcode = '42501';
  end if;
  select * into v_event from public.points_events where id = p_points_event_id;
  if not found
    or v_event.metadata->>'classId' is distinct from p_class_id
    or coalesce(v_event.metadata->>'outsideClass', '') <> 'true'
    or v_event.staff_id::text is distinct from auth.uid()::text then
    raise exception 'You can only undo changes made in this class.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.teacher_classroom_roster(p_class_id) r where r.student_id = v_event.student_id) then
    raise exception 'Student is outside your classroom access.' using errcode = '42501';
  end if;
  -- The point-write guard only allows changes registered as a classroom adjustment.
  insert into teacher_classroom_private.point_adjustments (transaction_id, user_id, student_id)
    values (pg_current_xact_id(), auth.uid(), v_event.student_id);
  v_result := teacher_classroom_private.reverse_points_event_tx(
    p_points_event_id, coalesce(nullif(v_event.staff_name, ''), 'Teacher'), 'teacher', 'Undo classroom action', 'classroom-undo'
  );
  delete from teacher_classroom_private.point_adjustments where transaction_id = pg_current_xact_id();
  return v_result;
end
$$;

revoke all on function public.teacher_classroom_undo_points_outside_class(text, bigint) from public, anon;
grant execute on function public.teacher_classroom_undo_points_outside_class(text, bigint) to authenticated;

create or replace function public.teacher_classroom_undo_points(
  p_session_id uuid,
  p_class_id text,
  p_points_event_id bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_session teacher_classroom_private.class_sessions%rowtype;
  v_event public.points_events%rowtype;
  v_result jsonb;
  v_count integer;
begin
  if auth.uid() is null or coalesce(public.dashboard_current_role(), '') not in ('teacher', 'rebbe') then
    raise exception 'An active classroom account is required.' using errcode = '42501';
  end if;
  select * into v_session from teacher_classroom_private.class_sessions
    where id = p_session_id and staff_id = auth.uid() and class_id = p_class_id and ended_at is null;
  if not found then
    raise exception 'This classroom session is unavailable.' using errcode = '42501';
  end if;
  select * into v_event from public.points_events where id = p_points_event_id;
  if not found or v_event.metadata->>'classroomSessionId' is distinct from p_session_id::text then
    raise exception 'You can only undo changes made in this class.' using errcode = '42501';
  end if;
  -- The point-write guard only allows changes registered as a classroom adjustment.
  insert into teacher_classroom_private.point_adjustments (transaction_id, user_id, student_id)
    values (pg_current_xact_id(), auth.uid(), v_event.student_id);
  v_result := teacher_classroom_private.reverse_points_event_tx(
    p_points_event_id, coalesce(nullif(v_event.staff_name, ''), 'Teacher'), 'teacher', 'Undo classroom action', 'classroom-undo'
  );
  delete from teacher_classroom_private.point_adjustments where transaction_id = pg_current_xact_id();
  select count(*) into v_count from public.points_events e
    where e.metadata->>'classroomSessionId' = p_session_id::text
      and e.metadata->>'classroomInterval' = v_event.metadata->>'classroomInterval'
      and e.student_id = v_event.student_id and e.event_type = 'deduction'
      and not exists (select 1 from public.points_events x where x.related_event_id = e.id and x.event_type = 'reversal');
  return v_result || jsonb_build_object('interval_deductions', v_count);
end;
$$;

revoke all on function public.teacher_classroom_undo_points(uuid, text, bigint) from public, anon, authenticated;
grant execute on function public.teacher_classroom_undo_points(uuid, text, bigint) to authenticated;
