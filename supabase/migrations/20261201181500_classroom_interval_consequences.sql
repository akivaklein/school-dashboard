-- Session identity and delivery state. Deductions remain in points_events.
create table teacher_classroom_private.class_sessions (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null,
  class_id text not null,
  interval smallint not null default 1 check (interval in (1, 2)),
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create unique index classroom_one_active_session
  on teacher_classroom_private.class_sessions (staff_id) where ended_at is null;

create table public.classroom_consequence_recipients (
  email text primary key check (email = lower(btrim(email)) and length(email) <= 254
    and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
);
alter table public.classroom_consequence_recipients enable row level security;
revoke all on public.classroom_consequence_recipients from public, anon, authenticated;
grant select, insert, delete on public.classroom_consequence_recipients to authenticated;
create policy classroom_recipients_admin on public.classroom_consequence_recipients
  for all to authenticated
  using (public.dashboard_current_role() = 'admin')
  with check (public.dashboard_current_role() = 'admin');

create table teacher_classroom_private.consequence_deliveries (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references teacher_classroom_private.class_sessions (id),
  interval smallint not null,
  student_id bigint not null,
  payload jsonb not null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  recipients text[],
  sender text,
  sent_at timestamptz,
  provider_id text,
  unique (session_id, interval, student_id)
);
create index classroom_consequences_pending
  on teacher_classroom_private.consequence_deliveries (created_at) where sent_at is null;
create index classroom_interval_points_lookup on public.points_events (
  (metadata->>'classroomSessionId'), (metadata->>'classroomInterval'), student_id
) where metadata ? 'classroomSessionId';
create unique index classroom_points_request_id on public.points_events ((metadata->>'classroomRequestId'))
  where metadata ? 'classroomRequestId';

create function public.teacher_classroom_session(p_action text, p_class_id text default null, p_session_id uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_staff uuid := auth.uid();
  v_session teacher_classroom_private.class_sessions%rowtype;
begin
  if v_staff is null or coalesce(public.dashboard_current_role(), '') not in ('teacher', 'rebbe') then
    raise exception 'An active classroom account is required.' using errcode = '42501';
  end if;
  -- Serialize concurrent starts for this staff member. Points and interval changes lock the session row.
  if p_action = 'start' then
    perform pg_advisory_xact_lock(hashtextextended(v_staff::text, 271));
  end if;
  select * into v_session from teacher_classroom_private.class_sessions
    where staff_id = v_staff and ended_at is null for update;
  if p_action = 'current' then
    if v_session.id is null or not exists (
      select 1 from public.teacher_class_access where user_id=v_staff and class_id=v_session.class_id
    ) then return null; end if;
  else
    perform 1 from public.teacher_class_access where user_id=v_staff and class_id=p_class_id for share;
    if not found then raise exception 'This class is outside your classroom access.' using errcode = '42501'; end if;
    if p_action = 'start' then
      if v_session.id is not null and v_session.class_id <> p_class_id and not exists (
        select 1 from public.teacher_class_access where user_id=v_staff and class_id=v_session.class_id
      ) then
        update teacher_classroom_private.class_sessions set ended_at=now() where id=v_session.id;
        v_session := null;
      end if;
      if v_session.id is null then
        insert into teacher_classroom_private.class_sessions (staff_id, class_id)
          values (v_staff, p_class_id) returning * into v_session;
      elsif v_session.class_id <> p_class_id then
        raise exception 'Finish your active class before starting another.';
      end if;
    elsif p_action in ('next', 'finish') then
      if v_session.id is null or v_session.id is distinct from p_session_id or v_session.class_id <> p_class_id then
        raise exception 'This classroom session is no longer active.';
      end if;
      if p_action = 'finish' then
        update teacher_classroom_private.class_sessions set ended_at=now() where id=v_session.id;
        return null;
      end if;
      update teacher_classroom_private.class_sessions set interval=2 where id=v_session.id returning * into v_session;
    else
      raise exception 'Unknown classroom session action.' using errcode = '22023';
    end if;
  end if;
  return jsonb_build_object('id', v_session.id, 'class_id', v_session.class_id, 'interval', v_session.interval);
end
$$;
revoke all on function public.teacher_classroom_session(text,text,uuid) from public, anon, authenticated;
grant execute on function public.teacher_classroom_session(text,text,uuid) to authenticated;

create function public.teacher_classroom_interval_counts(p_session_id uuid)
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
    group by e.student_id
  ) counts
$$;
revoke all on function public.teacher_classroom_interval_counts(uuid) from public, anon, authenticated;
grant execute on function public.teacher_classroom_interval_counts(uuid) to authenticated;

create function teacher_classroom_private.adjust_points(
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

  if p_teaching_action and not exists (
    select 1
    from (values
      (1, 'Quick +1'),
      (2, 'Quick +2'),
      (5, 'Quick +5'),
      (10, 'Quick +10'),
      (10, 'Bonus'),
      (1, 'Appropriate appearance'),
      (2, 'On-time to class'),
      (2, 'Ignored peer misbehavior'),
      (3, 'Major appropriate behavior'),
      (2, 'Completed homework'),
      (2, 'Helped a classmate'),
      (-1, 'Speaking without permission'),
      (-1, 'Off-task behavior'),
      (-1, 'Noncompliance'),
      (-1, 'Disruptive behavior'),
      (-2, 'Disrespect'),
      (-3, 'Physical aggression')
    ) as preset(points, reason)
    where preset.points = p_points_delta and preset.reason = p_reason
  ) then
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

create or replace function public.teacher_classroom_adjust_points(
  p_class_id text, p_student_id bigint, p_points_delta integer, p_reason text,
  p_teaching_action boolean default false, p_bulk_selection_size integer default 1
)
returns jsonb language sql security definer set search_path = '' as $$
  select teacher_classroom_private.adjust_points(p_class_id,p_student_id,p_points_delta,p_reason,
    p_teaching_action,p_bulk_selection_size,null)
$$;

create function public.teacher_classroom_interval_points(
  p_session_id uuid, p_interval integer, p_request_id uuid, p_class_id text, p_student_id bigint,
  p_points_delta integer, p_reason text, p_bulk_selection_size integer
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_session teacher_classroom_private.class_sessions%rowtype;
  v_previous public.points_events%rowtype;
  v_result jsonb;
  v_student public.students%rowtype;
  v_count integer;
begin
  if auth.uid() is null or coalesce(public.dashboard_current_role(), '') not in ('teacher', 'rebbe') then
    raise exception 'An active classroom account is required.' using errcode = '42501';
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
      or v_previous.reason is distinct from btrim(p_reason) then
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
    -- Use the existing locked points write, preset validation, membership checks and signed-in staff attribution.
    v_result := teacher_classroom_private.adjust_points(p_class_id, p_student_id, p_points_delta,
      p_reason, true, p_bulk_selection_size, jsonb_build_object(
        'classroomSessionId', p_session_id, 'classroomInterval', p_interval, 'classroomRequestId', p_request_id
      ));
  end if;

  select count(*) into v_count from public.points_events
    where metadata ? 'classroomSessionId' and metadata->>'classroomSessionId'=p_session_id::text
      and metadata->>'classroomInterval'=p_interval::text
      and student_id=p_student_id and event_type='deduction';

  if v_previous.id is null and p_points_delta < 0 and v_count = 6 then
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
revoke all on function public.teacher_classroom_interval_points(uuid,integer,uuid,text,bigint,integer,text,integer) from public, anon, authenticated;
grant execute on function public.teacher_classroom_interval_points(uuid,integer,uuid,text,bigint,integer,text,integer) to authenticated;

create function public.claim_classroom_consequence_deliveries(p_sender text)
returns table (id uuid, recipients text[], sender text, payload jsonb)
language sql security definer set search_path = '' as $$
  with configured as (
    select array_agg(r.email order by r.email) as emails from public.classroom_consequence_recipients r
  ), candidates as (
    select d.id
    from teacher_classroom_private.consequence_deliveries d cross join configured c
    where d.sent_at is null and d.created_at > now() - interval '23 hours'
      and (d.claimed_at is null or d.claimed_at < now() - interval '2 minutes')
      and coalesce(d.recipients, c.emails) is not null
      and nullif(p_sender, '') is not null
    order by d.created_at, d.id
    limit 8 for update of d skip locked
  )
  update teacher_classroom_private.consequence_deliveries d
    set claimed_at=now(), recipients=coalesce(d.recipients,c.emails), sender=coalesce(d.sender,p_sender)
    from candidates k cross join configured c where d.id=k.id
    returning d.id,d.recipients,d.sender,d.payload
$$;
revoke all on function public.claim_classroom_consequence_deliveries(text) from public, anon, authenticated;
grant execute on function public.claim_classroom_consequence_deliveries(text) to service_role;

create function public.complete_classroom_consequence_delivery(p_id uuid, p_provider_id text)
returns void language sql security definer set search_path = '' as $$
  update teacher_classroom_private.consequence_deliveries
    set sent_at=now(), provider_id=p_provider_id
    where id=p_id and claimed_at is not null and sent_at is null and nullif(p_provider_id,'') is not null
$$;
revoke all on function public.complete_classroom_consequence_delivery(uuid,text) from public, anon, authenticated;
grant execute on function public.complete_classroom_consequence_delivery(uuid,text) to service_role;
