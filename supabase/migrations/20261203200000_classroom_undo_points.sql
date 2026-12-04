-- Deductions that were undone no longer count toward the interval total.
create or replace function public.teacher_classroom_interval_counts(p_session_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(student_id, deductions), '{}'::jsonb)
  from (
    select e.student_id, count(*) as deductions
    from teacher_classroom_private.class_sessions s
    cross join lateral public.teacher_classroom_roster(s.class_id) r
    join public.points_events e on e.student_id=r.student_id
      and e.metadata->>'classroomSessionId'=s.id::text
      and e.metadata->>'classroomInterval'=s.interval::text
    where s.id=p_session_id and s.staff_id=auth.uid() and s.ended_at is null
      and e.event_type='deduction' and e.metadata ? 'classroomSessionId'
      and not exists (
        select 1 from public.points_events x
        where x.related_event_id = e.id and x.event_type = 'reversal'
      )
    group by e.student_id
  ) counts
$$;
revoke all on function public.teacher_classroom_interval_counts(uuid) from public, anon, authenticated;
grant execute on function public.teacher_classroom_interval_counts(uuid) to authenticated;

-- A teacher can take back a point change made in their own open class session.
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
  v_result := teacher_classroom_private.reverse_points_event_tx(
    p_points_event_id, coalesce(nullif(v_event.staff_name, ''), 'Teacher'), 'teacher', 'Undo classroom action', 'classroom-undo'
  );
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
