-- End-of-class report: built when the teacher presses Finish Class, shown on screen and saved for admins.
create table if not exists public.classroom_reports (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null unique,
  class_id text not null,
  staff_id uuid not null,
  staff_name text,
  started_at timestamptz,
  ended_at timestamptz not null default now(),
  report jsonb not null
);
alter table public.classroom_reports enable row level security;
revoke all on public.classroom_reports from public, anon;
revoke insert, update, delete on public.classroom_reports from authenticated;
grant select on public.classroom_reports to authenticated;
drop policy if exists "admins and owner read class reports" on public.classroom_reports;
create policy "admins and owner read class reports" on public.classroom_reports
  for select to authenticated
  using (public.dashboard_current_role() = 'admin' or staff_id = auth.uid());

create or replace function public.teacher_classroom_report(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s teacher_classroom_private.class_sessions%rowtype;
  v_report jsonb;
  v_since text;
begin
  if auth.uid() is null or coalesce(public.dashboard_current_role(), '') not in ('teacher', 'rebbe') then
    raise exception 'An active classroom account is required.' using errcode = '42501';
  end if;
  select * into v_s from teacher_classroom_private.class_sessions
    where id = p_session_id and staff_id = auth.uid() and ended_at is null;
  if not found then
    raise exception 'This classroom session is unavailable.' using errcode = '42501';
  end if;
  v_since := to_char(v_s.started_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS');

  with ev as (
    select e.student_id, e.points_delta, e.event_type, e.metadata->>'classroomInterval' as iv
    from public.points_events e
    where e.metadata->>'classroomSessionId' = p_session_id::text
      and e.event_type <> 'reversal'
      and not exists (select 1 from public.points_events x where x.related_event_id = e.id and x.event_type = 'reversal')
  ), per as (
    select student_id,
           coalesce(sum(points_delta), 0) as points,
           count(*) filter (where event_type = 'deduction' and iv = '1') as d1,
           count(*) filter (where event_type = 'deduction' and iv = '2') as d2
    from ev group by student_id
  )
  select jsonb_build_object(
    'class_id', v_s.class_id,
    'started_at', v_s.started_at,
    'ended_at', now(),
    'total_points', coalesce(sum(coalesce(per.points, 0)), 0),
    'students', coalesce(jsonb_agg(jsonb_build_object(
      'student_id', r.student_id,
      'name', r.student_name,
      'points', coalesce(per.points, 0),
      'reminders_interval_1', coalesce(per.d1, 0),
      'reminders_interval_2', coalesce(per.d2, 0),
      'was_in_class', exists (
        select 1 from jsonb_array_elements(coalesce(s.class_log, '[]'::jsonb)) e
        where e->>'type' = 'classroom-attendance' and e->>'classroomStatus' = 'present'
          and coalesce(e->>'recordedAt', '') >= v_since),
      'sign_outs', coalesce((
        select jsonb_agg(jsonb_build_object('note', e->>'note', 'at', e->>'recordedAt') order by e->>'recordedAt')
        from jsonb_array_elements(coalesce(s.class_log, '[]'::jsonb)) e
        where e->>'type' = 'out' and coalesce(e->>'recordedAt', '') >= v_since), '[]'::jsonb)
    ) order by r.student_name), '[]'::jsonb)
  ) into v_report
  from public.teacher_classroom_roster(v_s.class_id) r
  join public.students s on s.id = r.student_id
  left join per on per.student_id = r.student_id;

  insert into public.classroom_reports (session_id, class_id, staff_id, staff_name, started_at, ended_at, report)
  values (p_session_id, v_s.class_id, auth.uid(), coalesce(auth.jwt() ->> 'email', ''), v_s.started_at, now(), v_report)
  on conflict (session_id) do update set report = excluded.report, ended_at = excluded.ended_at;

  return v_report;
end
$$;
revoke all on function public.teacher_classroom_report(uuid) from public, anon;
grant execute on function public.teacher_classroom_report(uuid) to authenticated;
