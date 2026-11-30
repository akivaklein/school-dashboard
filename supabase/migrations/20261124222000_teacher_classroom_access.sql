-- Scoped teacher classroom operations and restrictions on legacy points access.

create table public.teacher_class_access (
  user_id uuid not null references auth.users(id) on delete cascade,
  class_id text not null references public.classes(id) on delete cascade,
  primary key (user_id, class_id)
);

alter table public.teacher_class_access enable row level security;

revoke all on public.teacher_class_access from public, anon, authenticated;
grant select on public.teacher_class_access to authenticated;
grant select, insert, delete on public.teacher_class_access to service_role;

create policy teacher_class_access_read
on public.teacher_class_access for select to authenticated
using (
  public.dashboard_is_admin()
  or (user_id = (select auth.uid()) and public.dashboard_current_role() in ('teacher', 'rebbe'))
);

create function public.teacher_classroom_classes()
returns table (class_id text, class_name text)
language sql stable security definer
set search_path = ''
as $$
  select c.id, c.name
  from public.teacher_class_access a
  join public.classes c on c.id = a.class_id
  where a.user_id = (select auth.uid())
    and public.dashboard_current_role() in ('teacher', 'rebbe')
  order by c.name, c.id;
$$;

create schema if not exists teacher_classroom_private;

create function teacher_classroom_private.presence_session_key(p_now timestamptz)
returns text language sql stable set search_path = '' as $$
  with clock as (select p_now at time zone 'America/New_York' as local_now),
  periods as (
    select id, sort_order,
      regexp_match(btrim(start_time), '^([0-9]{1,2}):([0-9]{2})(:[0-9]{2})?$') as starts,
      regexp_match(btrim(end_time), '^([0-9]{1,2}):([0-9]{2})(:[0-9]{2})?$') as ends
    from public.instructional_periods where status = 'active'
  )
  select to_char(local_now, 'YYYY-MM-DD') || ':' || coalesce((
    select id from periods
    where extract(isodow from local_now) between 1 and 4
      and starts[1]::integer < 24 and starts[2]::integer < 60
      and ends[1]::integer < 24 and ends[2]::integer < 60
      and extract(hour from local_now) * 60 + extract(minute from local_now)
        >= starts[1]::integer * 60 + starts[2]::integer
      and extract(hour from local_now) * 60 + extract(minute from local_now)
        < ends[1]::integer * 60 + ends[2]::integer
    order by sort_order, id limit 1
  ), 'manual') from clock
$$;

create function teacher_classroom_private.current_presence_log(p_log jsonb, p_key text)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'type', 'classroom-attendance',
    'classroomSessionKey', p_key,
    'classroomStatus', entry->>'classroomStatus'
  ) order by ordinal), '[]'::jsonb)
  from jsonb_array_elements(p_log) with ordinality as logs(entry, ordinal)
  where entry->>'type' = 'classroom-attendance' and entry->>'classroomSessionKey' = p_key
$$;
revoke all on function teacher_classroom_private.presence_session_key(timestamptz) from public, anon, authenticated;
revoke all on function teacher_classroom_private.current_presence_log(jsonb, text) from public, anon, authenticated;

create function public.teacher_classroom_roster(p_class_id text)
returns table (
  student_id bigint, student_name text, token_balance bigint, reminders integer,
  status text, daily_status text, departed boolean, class_log jsonb, session_key text
)
language sql stable security definer
set search_path = ''
as $$
  select s.id::bigint, s.name, coalesce(s.token_balance, 0)::bigint, s.reminders,
    s.status, s.daily_status, (s.departure_details is not null and s.departure_details <> 'null'::jsonb),
    teacher_classroom_private.current_presence_log(s.class_log, scope.session_key), scope.session_key
  from public.students s
  cross join (select teacher_classroom_private.presence_session_key(statement_timestamp()) as session_key) scope
  where s.archived_at is null
    and public.dashboard_current_role() in ('teacher', 'rebbe')
    and exists (
      select 1
      from public.teacher_class_access a
      where a.user_id = (select auth.uid()) and a.class_id = p_class_id
    )
    and (
      exists (
        select 1 from public.student_class_assignments a
        where a.student_id = s.id and a.class_id = p_class_id
      )
      or exists (
        select 1 from public.student_additional_classes a
        where a.student_id = s.id and a.class_id = p_class_id
      )
    )
  order by s.name, s.id;
$$;

revoke all on function public.teacher_classroom_classes() from public, anon;
revoke all on function public.teacher_classroom_roster(text) from public, anon;
grant execute on function public.teacher_classroom_classes() to authenticated;
grant execute on function public.teacher_classroom_roster(text) to authenticated;

create function public.teacher_classroom_adjust_points(
  p_class_id text,
  p_student_id bigint,
  p_points_delta integer,
  p_reason text,
  p_teaching_action boolean default false,
  p_bulk_selection_size integer default 1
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
    p_metadata => case when p_teaching_action
      then jsonb_build_object('bulkSelectionSize', p_bulk_selection_size, 'classId', p_class_id)
      else '{}'::jsonb end,
    p_staff_id => v_user_id::text
  );

  delete from teacher_classroom_private.point_adjustments where transaction_id = pg_current_xact_id();
  return v_result;
end;
$$;

revoke all on function public.teacher_classroom_adjust_points(text, bigint, integer, text, boolean, integer) from public, anon;
grant execute on function public.teacher_classroom_adjust_points(text, bigint, integer, text, boolean, integer) to authenticated;

create function public.teacher_classroom_set_presence(
  p_class_id text, p_student_id bigint, p_session_key text, p_status text,
  p_leave_reason text default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user_id uuid := auth.uid();
  v_role text := public.dashboard_current_role();
  v_staff_name text;
  v_student public.students%rowtype;
  v_now timestamptz := statement_timestamp();
  v_key text;
  v_previous text;
  v_location text;
  v_log jsonb;
  v_audit jsonb;
  v_note text;
begin
  if v_user_id is null or v_role is null or v_role not in ('teacher', 'rebbe') then
    raise exception 'An active teacher account is required.' using errcode = '42501';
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

  select * into v_student from public.students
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

  v_key := teacher_classroom_private.presence_session_key(v_now);
  if p_session_key is distinct from v_key then
    raise exception 'The classroom period changed. Refresh and try again.' using errcode = '22023';
  end if;
  if p_status is null or p_status not in ('present', 'unmarked')
    or (p_leave_reason is not null and (p_status <> 'unmarked'
      or p_leave_reason not in ('therapy', 'with-bt', 'menahel', 'unknown', 'other'))) then
    raise exception 'Invalid classroom presence transition.' using errcode = '22023';
  end if;

  v_log := coalesce(v_student.class_log, '[]'::jsonb);
  v_location := case when lower(btrim(v_student.status)) in ('late', 'not-arrived') then 'present'
    else lower(btrim(v_student.status)) end;
  v_previous := coalesce(
    teacher_classroom_private.current_presence_log(v_log, v_key) -> (-1)->>'classroomStatus',
    'unmarked'
  );
  if p_status = 'present' and (
    coalesce(lower(btrim(v_student.daily_status)), '') not in ('present', 'late')
    or (v_student.departure_details is not null and v_student.departure_details <> 'null'::jsonb)
    or coalesce(v_location, '') not in ('present', 'therapy', 'with-bt')
  ) then
    raise exception 'The student must be on campus before being marked in class.' using errcode = '22023';
  end if;

  if p_status <> v_previous then
    v_staff_name := coalesce(v_staff_name, 'Teacher');
    v_audit := jsonb_build_object('time', to_char(v_now at time zone 'America/New_York', 'HH24:MI'),
      'staffId', v_user_id::text, 'staffName', v_staff_name, 'recordedAt', v_now);
    if p_status = 'unmarked' and v_location = 'present' then
      if p_leave_reason is null then
        raise exception 'A leave reason is required.' using errcode = '22023';
      end if;
      v_note := case p_leave_reason when 'therapy' then 'Left for therapy'
        when 'with-bt' then 'Left with BT' when 'menahel' then 'Called to Menahel'
        when 'unknown' then 'Location unknown' else 'Left class' end;
      v_log := v_log || jsonb_build_array(v_audit || jsonb_build_object(
        'type', 'out', 'note', v_note || ' (recorded by ' || v_staff_name || ')'
      ));
      v_student.status := case when p_leave_reason in ('therapy', 'with-bt') then p_leave_reason else 'unknown' end;
      v_student.with_staff := null;
    elsif p_leave_reason is not null then
      raise exception 'The student location changed. Refresh and try again.' using errcode = '22023';
    end if;

    v_log := v_log || jsonb_build_array(v_audit || jsonb_build_object(
      'type', 'classroom-attendance', 'classroomSessionKey', v_key, 'classroomStatus', p_status,
      'note', 'Classroom attendance marked ' || p_status || ' by ' || v_staff_name
    ));
    update public.students set class_log = v_log, status = v_student.status, with_staff = v_student.with_staff
    where id = p_student_id;
  end if;
  return jsonb_build_object('status', v_student.status,
    'classLog', teacher_classroom_private.current_presence_log(v_log, v_key));
end
$$;
revoke all on function public.teacher_classroom_set_presence(text, bigint, text, text, text) from public, anon, authenticated;
grant execute on function public.teacher_classroom_set_presence(text, bigint, text, text, text) to authenticated;

-- The only writes permitted for classroom roles are audited adjustments.
revoke all on schema teacher_classroom_private from public, anon, authenticated, service_role;

create table teacher_classroom_private.point_adjustments (
  transaction_id xid8 primary key,
  user_id uuid not null,
  student_id bigint not null
);
revoke all on teacher_classroom_private.point_adjustments from public, anon, authenticated, service_role;

create function teacher_classroom_private.guard_point_write()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_role text := public.dashboard_current_role();
  v_student_id bigint;
begin
  if v_user_id is not null and (v_role is null or v_role in ('teacher', 'rebbe')) then
    if tg_table_name = 'students' then
      if old.token_balance is not distinct from new.token_balance then
        return new;
      end if;
      v_student_id := old.id;
    elsif tg_op = 'INSERT' then
      v_student_id := new.student_id;
    end if;

    if not exists (
      select 1
      from teacher_classroom_private.point_adjustments a
      where a.transaction_id = pg_current_xact_id_if_assigned()
        and a.user_id = v_user_id and a.student_id = v_student_id
    ) then
      raise exception 'Use the classroom point adjustment.' using errcode = '42501';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function teacher_classroom_private.guard_point_write() from public, anon, authenticated;
create trigger teacher_classroom_guard_student_balance
before update of token_balance on public.students
for each row execute function teacher_classroom_private.guard_point_write();

create trigger teacher_classroom_guard_ledger
before insert or update or delete on public.points_events
for each row execute function teacher_classroom_private.guard_point_write();

-- A single membership check serves the restrictive policies. Restricted
-- student data remains subject to its existing permissive policies as well.
create function public.teacher_classroom_can_read_student(p_student_id bigint)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.teacher_class_access access
    join public.students student on student.id = p_student_id
    where access.user_id = (select auth.uid())
      and student.archived_at is null
      and (
        exists (
          select 1 from public.student_class_assignments a
          where a.student_id = student.id and a.class_id = access.class_id
        )
        or exists (
          select 1 from public.student_additional_classes a
          where a.student_id = student.id and a.class_id = access.class_id
        )
      )
  );
$$;

revoke all on function public.teacher_classroom_can_read_student(bigint) from public, anon;
grant execute on function public.teacher_classroom_can_read_student(bigint) to authenticated;

create policy teacher_classroom_limit_student_reads
on public.students as restrictive for select to authenticated
using (
  (select public.dashboard_current_role()) not in ('teacher', 'rebbe')
  or public.teacher_classroom_can_read_student(id)
);

-- Secure roster membership cannot be public or anonymously writable.
revoke all on public.classes, public.student_additional_classes from public, anon;

create policy teacher_classroom_no_anonymous_classes
on public.classes as restrictive for all to anon
using (false) with check (false);

create policy teacher_classroom_no_anonymous_memberships
on public.student_additional_classes as restrictive for all to anon
using (false) with check (false);

create policy teacher_classroom_limit_class_reads
on public.classes as restrictive for select to authenticated
using (
  (select public.dashboard_current_role()) not in ('teacher', 'rebbe')
  or exists (
    select 1 from public.teacher_class_access access
    where access.user_id = (select auth.uid()) and access.class_id = classes.id
  )
);

-- No direct classroom writes to the protected base tables. Restrictive
-- policies also cover existing permissive policies for these roles.
do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'students', 'classes', 'student_class_assignments', 'student_additional_classes',
    'points_events'
  ] loop
    execute format(
      'create policy teacher_classroom_no_direct_insert on public.%I as restrictive for insert to authenticated with check ((select public.dashboard_current_role()) not in (''teacher'', ''rebbe''))',
      v_table
    );
    execute format(
      'create policy teacher_classroom_no_direct_update on public.%I as restrictive for update to authenticated using ((select public.dashboard_current_role()) not in (''teacher'', ''rebbe''))',
      v_table
    );
    execute format(
      'create policy teacher_classroom_no_direct_delete on public.%I as restrictive for delete to authenticated using ((select public.dashboard_current_role()) not in (''teacher'', ''rebbe''))',
      v_table
    );
  end loop;

  for v_table in
    select c.relname
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    join pg_catalog.pg_attribute a on a.attrelid = c.oid
    where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relrowsecurity
      and c.relname <> 'store_redemptions'
      and a.attname = 'student_id' and not a.attisdropped
      and a.atttypid in ('integer'::regtype, 'bigint'::regtype)
  loop
    execute format(
      'create policy teacher_classroom_limit_student_reads on public.%I as restrictive for select to authenticated using ((select public.dashboard_current_role()) not in (''teacher'', ''rebbe'') or public.teacher_classroom_can_read_student(student_id))',
      v_table
    );
  end loop;
end;
$$;

create function public.save_dashboard_classroom_account(
  p_user_id uuid,
  p_role text,
  p_display_name text,
  p_active boolean,
  p_permissions jsonb,
  p_class_ids text[],
  p_invited_by uuid
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  insert into public.user_roles (user_id, role, display_name, is_active, permissions, invited_at, invited_by)
  values (
    p_user_id, p_role, p_display_name, p_active, p_permissions,
    case when p_invited_by is not null then now() end,
    p_invited_by
  )
  on conflict (user_id) do update
  set role = excluded.role,
      display_name = excluded.display_name,
      is_active = excluded.is_active,
      permissions = excluded.permissions,
      invited_at = coalesce(excluded.invited_at, user_roles.invited_at),
      invited_by = coalesce(excluded.invited_by, user_roles.invited_by),
      updated_at = now();

  if p_role not in ('teacher', 'rebbe') or p_class_ids is not null then
    delete from public.teacher_class_access where user_id = p_user_id;
  end if;
  if p_role in ('teacher', 'rebbe') and p_class_ids is not null then
    insert into public.teacher_class_access (user_id, class_id)
    select p_user_id, class_id from unnest(p_class_ids) as grants(class_id)
    on conflict do nothing;
  end if;
end;
$$;

revoke all on function public.save_dashboard_classroom_account(uuid, text, text, boolean, jsonb, text[], uuid) from public, anon, authenticated;
grant execute on function public.save_dashboard_classroom_account(uuid, text, text, boolean, jsonb, text[], uuid) to service_role;

-- Guard legacy entry points before they can read or mutate transaction data.
create function teacher_classroom_private.require_legacy_points_access()
returns void
language plpgsql stable
set search_path = ''
as $$
declare
  v_role text := public.dashboard_current_role();
begin
  if auth.uid() is not null and (v_role is null or v_role in ('teacher', 'rebbe')) then
    raise exception 'Use the classroom point adjustment.' using errcode = '42501';
  end if;
end;
$$;
revoke all on function teacher_classroom_private.require_legacy_points_access() from public, anon, authenticated, service_role;

alter function public.apply_points_event_tx(bigint, integer, text, text, text, text, text, text, text, text, bigint, jsonb, integer, text, text) set schema teacher_classroom_private;
revoke all on function teacher_classroom_private.apply_points_event_tx(bigint, integer, text, text, text, text, text, text, text, text, bigint, jsonb, integer, text, text) from public, anon, authenticated, service_role;

create function public.apply_points_event_tx(
  p_student_id bigint,
  p_points_delta integer,
  p_staff_name text,
  p_staff_role text default 'staff',
  p_event_type text default 'adjustment',
  p_category text default 'admin',
  p_reason text default 'Adjustment',
  p_note text default null,
  p_source_page text default null,
  p_source_context text default null,
  p_related_event_id bigint default null,
  p_metadata jsonb default '{}'::jsonb,
  p_reminder_delta integer default 0,
  p_student_name text default null,
  p_staff_id text default null
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
begin
  perform teacher_classroom_private.require_legacy_points_access();
  return teacher_classroom_private.apply_points_event_tx(p_student_id, p_points_delta, p_staff_name, p_staff_role, p_event_type, p_category, p_reason, p_note, p_source_page, p_source_context, p_related_event_id, p_metadata, p_reminder_delta, p_student_name, p_staff_id);
end;
$$;

revoke all on function public.apply_points_event_tx(bigint, integer, text, text, text, text, text, text, text, text, bigint, jsonb, integer, text, text) from public, anon;
grant execute on function public.apply_points_event_tx(bigint, integer, text, text, text, text, text, text, text, text, bigint, jsonb, integer, text, text) to authenticated, service_role;

alter function public.reverse_points_event_tx(bigint, text, text, text, text) set schema teacher_classroom_private;
revoke all on function teacher_classroom_private.reverse_points_event_tx(bigint, text, text, text, text) from public, anon, authenticated, service_role;

create function public.reverse_points_event_tx(
  p_target_event_id bigint,
  p_staff_name text,
  p_staff_role text default 'staff',
  p_note text default null,
  p_source_context text default 'history-undo'
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
begin
  perform teacher_classroom_private.require_legacy_points_access();
  return teacher_classroom_private.reverse_points_event_tx(p_target_event_id, p_staff_name, p_staff_role, p_note, p_source_context);
end;
$$;

revoke all on function public.reverse_points_event_tx(bigint, text, text, text, text) from public, anon;
grant execute on function public.reverse_points_event_tx(bigint, text, text, text, text) to authenticated, service_role;
