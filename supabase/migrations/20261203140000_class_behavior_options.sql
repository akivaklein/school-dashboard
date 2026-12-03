create table public.class_behavior_options (
  id uuid primary key default gen_random_uuid(),
  class_id text not null references public.classes(id),
  label text not null check (label = btrim(label) and length(label) between 1 and 200),
  points integer not null check (points <> 0),
  sort_order integer not null default 0,
  enabled boolean not null default true,
  archived_at timestamptz,
  version integer not null default 1
);
create index on public.class_behavior_options (class_id, sort_order, id);
alter table public.class_behavior_options enable row level security;
revoke all on public.class_behavior_options from public, anon, authenticated;
grant select, insert, update on public.class_behavior_options to authenticated;

create policy class_behavior_admin_select on public.class_behavior_options
  for select to authenticated using (public.dashboard_current_role() = 'admin');
create policy class_behavior_admin_insert on public.class_behavior_options
  for insert to authenticated with check (public.dashboard_current_role() = 'admin');
create policy class_behavior_admin_update on public.class_behavior_options
  for update to authenticated using (public.dashboard_current_role() = 'admin')
  with check (public.dashboard_current_role() = 'admin');

create function teacher_classroom_private.version_behavior_option()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.class_id is distinct from old.class_id or new.id is distinct from old.id then
    raise exception 'A behavior option cannot move to another class.';
  end if;
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger version_behavior_option before update on public.class_behavior_options
for each row execute function teacher_classroom_private.version_behavior_option();

create function teacher_classroom_private.seed_behavior_options(p_class_id text)
returns void language sql security definer set search_path = '' as $$
  insert into public.class_behavior_options (class_id, sort_order, points, label)
  select p_class_id, preset.position, preset.points, preset.label
  from (values
    (1,1,'Appropriate appearance'), (2,2,'On-time to class'),
    (3,2,'Ignored peer misbehavior'), (4,3,'Major appropriate behavior'),
    (5,2,'Completed homework'), (6,2,'Helped a classmate'), (7,10,'Bonus'),
    (1,-1,'Speaking without permission'), (2,-1,'Off-task behavior'),
    (3,-1,'Noncompliance'), (4,-1,'Disruptive behavior'),
    (5,-2,'Disrespect'), (6,-3,'Physical aggression')
  ) preset(position,points,label);
$$;
revoke all on function teacher_classroom_private.seed_behavior_options(text) from public, anon, authenticated;
select teacher_classroom_private.seed_behavior_options(id) from public.classes;

create function teacher_classroom_private.seed_class_behaviors()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform teacher_classroom_private.seed_behavior_options(new.id);
  return new;
end;
$$;
create trigger seed_class_behaviors after insert on public.classes
for each row execute function teacher_classroom_private.seed_class_behaviors();

create function public.teacher_classroom_behavior_options(p_class_id text)
returns setof public.class_behavior_options
language sql stable security definer set search_path = '' as $$
  select o.* from public.class_behavior_options o
  where o.class_id = p_class_id and o.enabled and o.archived_at is null
    and public.dashboard_current_role() in ('teacher','rebbe')
    and exists (select 1 from public.teacher_class_access a
      where a.class_id = p_class_id and a.user_id = auth.uid())
  order by o.sort_order, o.id;
$$;
revoke all on function public.teacher_classroom_behavior_options(text) from public, anon, authenticated;
grant execute on function public.teacher_classroom_behavior_options(text) to authenticated;

create or replace function teacher_classroom_private.adjust_points(
  p_class_id text,
  p_student_id bigint,
  p_points_delta integer,
  p_reason text,
  p_teaching_action boolean,
  p_bulk_selection_size integer,
  p_interval_metadata jsonb
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_role text := public.dashboard_current_role();
  v_staff_name text;
  v_result jsonb;
  v_balance bigint;
begin
  if v_user_id is null or v_role is null or v_role not in ('teacher', 'rebbe') then
    raise exception 'An active teacher account is required.' using errcode = '42501';
  end if;

  if p_points_delta is null or p_points_delta = 0
      or nullif(btrim(p_reason), '') is null or length(btrim(p_reason)) > 200 then
    raise exception 'Enter a nonzero point adjustment and a reason of up to 200 characters.'
      using errcode = '22023';
  end if;

  select nullif(btrim(ur.display_name), '') into v_staff_name
  from public.user_roles ur
  where ur.user_id = v_user_id and ur.is_active and ur.role = v_role
  for share;
  if not found then
    raise exception 'An active teacher account is required.' using errcode = '42501';
  end if;

  perform 1 from public.teacher_class_access
  where user_id = v_user_id and class_id = p_class_id
  for share;
  if not found then
    raise exception 'This student is outside your classroom access.' using errcode = '42501';
  end if;

  select coalesce(token_balance, 0) into v_balance from public.students
  where id = p_student_id and archived_at is null
  for update;
  if not found then
    raise exception 'This student is outside your classroom access.' using errcode = '42501';
  end if;

  perform 1 from public.student_class_assignments
  where student_id = p_student_id and class_id = p_class_id
  for share;
  if not found then
    perform 1 from public.student_additional_classes
    where student_id = p_student_id and class_id = p_class_id
    for share;
    if not found then
      raise exception 'This student is outside your classroom access.' using errcode = '42501';
    end if;
  end if;

  if p_teaching_action and (p_bulk_selection_size is null or p_bulk_selection_size < 1) then
    raise exception 'Teaching Mode selection size must be positive';
  end if;

  if p_teaching_action and not coalesce(p_interval_metadata ? 'behaviorOptionId', false)
    and (p_points_delta, p_reason) not in ((1,'Quick +1'),(2,'Quick +2'),(5,'Quick +5'),(10,'Quick +10')) then
    raise exception 'Unknown Teaching Mode point action';
  end if;

  if p_points_delta < 0 and v_balance < -(p_points_delta::bigint) then
    raise exception 'The student does not have enough points.' using errcode = '22023';
  end if;

  insert into teacher_classroom_private.point_adjustments (transaction_id, user_id, student_id)
  values (pg_current_xact_id(), v_user_id, p_student_id);

  v_result := teacher_classroom_private.apply_points_event_tx(
    p_student_id => p_student_id,
    p_points_delta => p_points_delta,
    p_staff_name => coalesce(v_staff_name, 'Teacher'),
    p_staff_role => v_role,
    p_category => case when p_teaching_action then 'teaching' else 'classroom' end,
    p_reason => btrim(p_reason),
    p_source_page => case when p_teaching_action then 'teaching' else 'teacher-classroom' end,
    p_source_context => case when p_teaching_action then 'teaching-mode-bulk-action' else p_class_id end,
    p_event_type => case when not coalesce(p_teaching_action, false) then 'adjustment' when p_points_delta > 0 then 'award' else 'deduction' end,
    p_reminder_delta => case when p_teaching_action and p_points_delta < 0 then 1 else 0 end,
    p_metadata => (case when p_teaching_action
      then jsonb_build_object('bulkSelectionSize', p_bulk_selection_size, 'classId', p_class_id)
      else '{}'::jsonb end) || coalesce(p_interval_metadata, '{}'::jsonb),
    p_staff_id => v_user_id::text
  );

  delete from teacher_classroom_private.point_adjustments where transaction_id = pg_current_xact_id();
  return v_result;
end;
$$;

revoke all on function teacher_classroom_private.adjust_points(text,bigint,integer,text,boolean,integer,jsonb) from public, anon, authenticated, service_role;

create function public.teacher_classroom_record_points(
  p_session_id uuid, p_interval integer, p_request_id uuid, p_class_id text, p_student_id bigint,
  p_points_delta integer, p_reason text, p_bulk_selection_size integer,
  p_manual boolean, p_option_id uuid, p_option_version integer
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_session teacher_classroom_private.class_sessions%rowtype;
  v_previous public.points_events%rowtype;
  v_result jsonb;
  v_student public.students%rowtype;
  v_count integer;
  v_option public.class_behavior_options%rowtype;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_manual boolean := coalesce(p_manual, false);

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
  select * into v_session from teacher_classroom_private.class_sessions
    where id=p_session_id and staff_id=auth.uid() and class_id=p_class_id for update;
  if not found then raise exception 'This classroom session is unavailable.' using errcode = '42501'; end if;

  select * into v_previous from public.points_events
    where metadata ? 'classroomRequestId' and metadata->>'classroomRequestId'=p_request_id::text;
  if found then
    if v_previous.metadata->>'classroomSessionId' is distinct from p_session_id::text
      or v_previous.metadata->>'classroomInterval' is distinct from p_interval::text
      or v_previous.student_id is distinct from p_student_id
      or v_previous.points_delta is distinct from p_points_delta
      or v_previous.reason is distinct from v_reason
      or (v_previous.event_type = 'adjustment') is distinct from v_manual
      or v_previous.metadata->>'behaviorOptionId' is distinct from p_option_id::text
      or (p_option_id is not null and v_previous.metadata->>'behaviorOptionVersion' is distinct from p_option_version::text) then
      raise exception 'This classroom action identifier is already in use.';
    end if;
    -- The roster RPC rechecks grants and membership even on retry.
    select jsonb_build_object('event_id', v_previous.id, 'student_id', r.student_id,
      'next_points', r.token_balance, 'next_reminders', r.reminders)
    into v_result from public.teacher_classroom_roster(p_class_id) r where r.student_id=p_student_id;
    if not found then raise exception 'Student is outside your classroom access.' using errcode = '42501'; end if;
  else
    if v_session.ended_at is not null or p_interval is distinct from v_session.interval::integer then
      raise exception 'The classroom interval changed. Refresh and try again.';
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
    v_result := teacher_classroom_private.adjust_points(p_class_id, p_student_id, p_points_delta,
      v_reason, not v_manual, p_bulk_selection_size, jsonb_build_object(
         'classroomSessionId', p_session_id, 'classroomInterval', p_interval, 'classroomRequestId', p_request_id,
        'classId', p_class_id
      ) || case when p_option_id is null then '{}'::jsonb
        else jsonb_build_object('behaviorOptionId', p_option_id, 'behaviorOptionVersion', p_option_version) end);
  end if;

  select count(*) into v_count from public.points_events
    where metadata ? 'classroomSessionId' and metadata->>'classroomSessionId'=p_session_id::text
      and metadata->>'classroomInterval'=p_interval::text
      and student_id=p_student_id and event_type='deduction';

  if v_previous.id is null and p_option_id is not null and p_points_delta < 0 and v_count = 6 then
    select * into v_student from public.students where id=p_student_id;
    insert into teacher_classroom_private.consequence_deliveries (session_id, interval, student_id, payload)
    select p_session_id, p_interval, p_student_id, jsonb_build_object(
      'student', v_student.name, 'className', c.name, 'interval', p_interval, 'occurredAt', now(),
      'count', v_count, 'deductions', (
        select jsonb_agg(jsonb_build_object('reason', e.reason, 'staff', e.staff_name, 'at', e.created_at) order by e.id)
        from public.points_events e
        where e.metadata ? 'classroomSessionId' and e.metadata->>'classroomSessionId'=p_session_id::text
          and e.metadata->>'classroomInterval'=p_interval::text
          and e.student_id=p_student_id and e.event_type='deduction'
      )
    ) from public.classes c where c.id=p_class_id
    on conflict (session_id, interval, student_id) do nothing;
  end if;
  return v_result || jsonb_build_object('interval_deductions', v_count);
end
$$;
revoke all on function public.teacher_classroom_record_points(uuid,integer,uuid,text,bigint,integer,text,integer,boolean,uuid,integer) from public, anon, authenticated;
grant execute on function public.teacher_classroom_record_points(uuid,integer,uuid,text,bigint,integer,text,integer,boolean,uuid,integer) to authenticated;


-- Older classroom callers may still issue Quick Points. The private helper now
-- requires a validated option for every configured behavior.

revoke execute on function public.teacher_classroom_adjust_points(text,bigint,integer,text,boolean,integer) from public, anon, authenticated;
