-- Small point boxes on each student card: the points the teacher gave in the running class,
-- or (before class starts) the points they gave outside a class in the last 12 hours.
create or replace function public.teacher_classroom_point_chips(p_class_id text, p_session_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(public.dashboard_current_role(), '') not in ('teacher', 'rebbe') then
    raise exception 'An active classroom account is required.' using errcode = '42501';
  end if;
  if p_session_id is not null and not exists (
    select 1 from teacher_classroom_private.class_sessions s
    where s.id = p_session_id and s.staff_id = auth.uid() and s.class_id = p_class_id and s.ended_at is null
  ) then
    raise exception 'This classroom session is unavailable.' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'event_id', e.id, 'student_id', e.student_id, 'points_delta', e.points_delta, 'reason', e.reason
    ) order by e.id)
    from public.points_events e
    where e.student_id in (select r.student_id from public.teacher_classroom_roster(p_class_id) r)
      and e.event_type <> 'reversal'
      and e.staff_id::text = auth.uid()::text
      and not exists (select 1 from public.points_events x where x.related_event_id = e.id and x.event_type = 'reversal')
      and (
        (p_session_id is not null and e.metadata->>'classroomSessionId' = p_session_id::text)
        or (p_session_id is null and e.metadata->>'outsideClass' = 'true' and e.metadata->>'classId' = p_class_id
            and e.created_at > now() - interval '12 hours')
      )
  ), '[]'::jsonb);
end
$$;

revoke all on function public.teacher_classroom_point_chips(text, uuid) from public, anon;
grant execute on function public.teacher_classroom_point_chips(text, uuid) to authenticated;
