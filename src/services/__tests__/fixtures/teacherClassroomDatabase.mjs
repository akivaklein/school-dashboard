import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const migrations = new URL('../../../../supabase/migrations/', import.meta.url)
const read = name => readFileSync(new URL(name, migrations), 'utf8')
const run = (args, input) => spawnSync('docker', args, { input, encoding: 'utf8', timeout: 30000 })
const result = run(['run', '--rm', '--network', 'none', '-d', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17'])
assert.equal(result.status, 0, result.stderr)
const container = result.stdout.trim()
const psql = sql => {
  const result = run(['exec', '-i', container, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres'], sql)
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}

const teacherA = '10000000-0000-0000-0000-000000000001'
const teacherB = '10000000-0000-0000-0000-000000000002'
const principal = '10000000-0000-0000-0000-000000000003'
const register = '10000000-0000-0000-0000-000000000004'
const bootstrap = `
  create role anon;
  create role authenticated;
  create role service_role bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth to public;
`
const fixture = `
  alter table public.students add column archived_at timestamptz;
  alter table public.students alter column token_balance type bigint;
  create table public.classes (id text primary key, name text not null);
  create table if not exists public.instructional_periods (
    id text primary key, sort_order integer not null, start_time text, end_time text, status text not null
  );
  create table public.student_additional_classes (
    student_id bigint not null, class_id text not null, primary key (student_id, class_id)
  );
  create table public.user_roles (
    user_id uuid primary key references auth.users,
    role text not null, display_name text not null, is_active boolean not null,
    permissions jsonb, invited_at timestamptz, invited_by uuid, updated_at timestamptz
  );
  create function public.dashboard_current_role() returns text language sql stable security definer
  as $$ select role from public.user_roles where is_active and user_id = auth.uid() $$;
  create function public.dashboard_is_admin() returns boolean language sql stable
  as $$ select coalesce(public.dashboard_current_role() in ('admin', 'principal'), false) $$;
  do $$
  declare table_name text;
  begin
    foreach table_name in array array[
      'classes', 'students', 'student_class_assignments', 'student_additional_classes',
      'points_events', 'store_items', 'store_redemptions'
    ] loop
      execute format('alter table public.%I enable row level security', table_name);
      execute format('grant select, insert, update, delete on public.%I to authenticated', table_name);
      execute format('create policy broad_existing_access on public.%I using (true) with check (true)', table_name);
    end loop;
  end;
  $$;
  grant all on public.classes, public.student_additional_classes to anon;
  create policy legacy_anon_classes on public.classes to anon using (true) with check (true);
  create policy legacy_anon_memberships on public.student_additional_classes to anon using (true) with check (true);
  grant usage, select on all sequences in schema public to authenticated;
  grant select, insert, update on public.user_roles to service_role;
  insert into auth.users values ('${teacherA}'), ('${teacherB}'), ('${principal}'), ('${register}');
  insert into public.classes values ('a', 'Class A'), ('b', 'Class B');
  insert into public.store_items (id, name, cost, stock) values (5, 'Sample item', 2, 4);
  insert into public.students (id, name, token_balance, archived_at) values
    (1, 'Amy', 10, null), (2, 'Ben', 12, null), (3, 'Cara', 4, null), (4, 'Archived', 1, now());
  insert into public.student_class_assignments (student_id, class_id) values (1, 'a'), (2, 'b'), (4, 'a');
  insert into public.student_additional_classes (student_id, class_id) values (3, 'a');
`

const asUser = (uid, query) => psql(`
  begin;
  set local role authenticated;
  set local request.jwt.claim.sub = '${uid}';
  ${query}
  commit;
`)
const assertDenied = query => `
  do $test$
  begin
    ${query};
    raise exception 'Unexpected access';
  exception when insufficient_privilege then null;
  end
  $test$;
`

try {
  const wait = spawnSync('docker', ['exec', container, 'sh', '-c',
    'for attempt in $(seq 1 30); do pg_isready -h 127.0.0.1 -U postgres >/dev/null && exit 0; sleep 1; done; exit 1'],
  { encoding: 'utf8', timeout: 35000 })
  assert.equal(wait.status, 0, wait.stderr)

  psql(bootstrap)
  psql(read('20260806_base_schema_secure_yk.sql'))
  psql(fixture)
  const tokenStoreSchema = () => psql(`
    select to_jsonb(policy) from pg_policies policy
    where schemaname = 'public' and tablename in ('store_items', 'store_redemptions')
    order by tablename, policyname;
    select n.nspname, pg_get_functiondef(p.oid), p.proacl
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where p.proname in ('redeem_store_purchase_tx', 'reverse_store_purchase_tx')
    order by n.nspname, p.proname, p.oid;
    select relname, relacl, relrowsecurity, relforcerowsecurity from pg_class
    where oid in ('public.store_items'::regclass, 'public.store_redemptions'::regclass)
    order by relname;
  `)
  const originalTokenStoreSchema = tokenStoreSchema()
  psql(read('20261124222000_teacher_classroom_access.sql'))
  psql(read('20261201134000_classroom_presence_establish_arrival.sql'))
  psql(read('20261201152000_classroom_presence_confirm_return.sql'))
  psql(read('20261201161000_classroom_presence_period_leave.sql'))
  assert.equal(tokenStoreSchema(), originalTokenStoreSchema)
  psql(`
    set role service_role;
    select public.save_dashboard_classroom_account('${teacherA}', 'teacher', 'Teacher A', true, '{}', '{a}', null);
    select public.save_dashboard_classroom_account('${teacherB}', 'rebbe', 'Teacher B', true, '{}', '{b}', null);
    select public.save_dashboard_classroom_account('${principal}', 'principal', 'Principal', true, '{}', null, null);
    select public.save_dashboard_classroom_account('${register}', 'register', 'Register', true, '{}', null, null);
  `)

  psql(`
    set role anon;
    ${assertDenied('perform id from public.classes')}
    ${assertDenied('perform class_id from public.student_additional_classes')}
    ${assertDenied("update public.student_additional_classes set class_id = 'b'")}
  `)
  assert.equal(asUser(teacherA, 'select class_id from public.teacher_classroom_classes();'), 'a')
  assert.equal(asUser(teacherB, 'select class_id from public.teacher_classroom_classes();'), 'b')
  const classroomSession = "(select session_key from public.teacher_classroom_roster('a') where student_id = 1)"
  psql("update public.students set status = 'not-arrived', daily_status = 'not-arrived', departure_details = null where id = 1;")
  assert.equal(asUser(teacherA,
    `select public.teacher_classroom_set_presence('a', 1, ${classroomSession}, 'present')->'classLog'->0->>'classroomStatus';`),
    'present')
  assert.equal(asUser(teacherA, "select daily_status from public.teacher_classroom_roster('a') where student_id = 1;"), 'present')
  assert.equal(psql("select daily_status || ':' || status from public.students where id = 1;"), 'present:present')
  asUser(teacherA, assertDenied(
    `perform public.teacher_classroom_set_presence('a', 2, ${classroomSession}, 'present')`
  ))
  asUser(teacherB, assertDenied(
    "perform public.teacher_classroom_set_presence('a', 1, 'invalid', 'unmarked', 'therapy')"
  ))
  assert.throws(() => asUser(teacherA,
    `select public.teacher_classroom_set_presence('a', 1, ${classroomSession}, 'unmarked');`),
  /A leave reason is required/)
  assert.equal(asUser(teacherA,
    `select public.teacher_classroom_set_presence('a', 1, ${classroomSession}, 'unmarked', 'therapy')->>'status';`),
    'therapy')
  assert.equal(psql("select string_agg(entry->>'type', ',' order by ordinal) from public.students cross join lateral jsonb_array_elements(class_log) with ordinality as log(entry, ordinal) where id = 1;"),
    'attendance-update,classroom-attendance,out,classroom-attendance')
  assert.equal(asUser(teacherA,
    `select public.teacher_classroom_set_presence('a', 1, ${classroomSession}, 'present')->'classLog'->(-1)->>'classroomStatus';`),
    'present')
  assert.equal(psql(`select string_agg(entry->>'type', ',' order by ordinal)
    from public.students cross join lateral jsonb_array_elements(class_log) with ordinality as log(entry, ordinal)
    where id = 1;`), 'attendance-update,classroom-attendance,out,classroom-attendance,classroom-attendance')
  assert.equal(psql(`select count(*) from public.students cross join lateral jsonb_array_elements(class_log) entry
    where id = 1 and entry->>'staffId' = '${teacherA}' and entry->>'staffName' = 'Teacher A';`), '5')
  psql(`update public.students set daily_status = 'left-early', status = 'off-campus',
    departure_details = '{"timeDeparted":"11:00"}'::jsonb,
    class_log = class_log || '[{"type":"departure-details","time":"11:00"}]'::jsonb where id = 1;`)
  const markInClass = `public.teacher_classroom_set_presence('a', 1, ${classroomSession}, 'present')`
  assert.equal(asUser(teacherA, `select ${markInClass}->>'departed';`), 'false')
  assert.equal(psql("select daily_status || ':' || status || ':' || (departure_details is null)::text || ':' || (late_details is null)::text from public.students where id = 1;"), 'present:present:true:true')
  assert.equal(psql("select count(*) from public.students cross join lateral jsonb_array_elements(class_log) e where id = 1 and e->>'type' = 'departure-details';"), '1')
  assert.equal(psql("select count(*) from public.students cross join lateral jsonb_array_elements(class_log) e where id = 1 and e->>'type' = 'departure-cleared';"), '1')
  psql("update public.students set daily_status = 'unknown', status = 'unknown' where id = 1;")
  assert.equal(asUser(teacherA, `select ${markInClass}->>'dailyStatus';`), 'present')
  assert.equal(asUser(teacherA, "select daily_status || ':' || status from public.teacher_classroom_roster('a') where student_id = 1;"), 'present:present')
  const sessionDate = psql("select split_part(teacher_classroom_private.presence_session_key(statement_timestamp()), ':', 1);")
  assert.match(sessionDate, /^\d{4}-\d{2}-\d{2}$/)
  const previousPeriod = `'${sessionDate}:fixture-previous-period'`
  psql(`update public.students set class_log = class_log || jsonb_build_array(jsonb_build_object(
    'type', 'classroom-attendance', 'classroomSessionKey', ${previousPeriod}, 'classroomStatus', 'present'
  )) where id = 1;`)
  const leaveAfterRollover = `public.teacher_classroom_set_presence('a', 1, ${previousPeriod}, 'unmarked', 'other')`
  assert.equal(asUser(teacherA, `select ${leaveAfterRollover}->'classLog'->(-1)->>'classroomStatus';`), 'unmarked')
  assert.equal(asUser(teacherA, `select class_log->(-1)->>'classroomStatus' from public.teacher_classroom_roster('a') where student_id=1;`), 'unmarked')
  const afterLeaveCount = psql('select jsonb_array_length(class_log) from public.students where id=1;')
  assert.throws(() => asUser(teacherA, `select ${leaveAfterRollover};`), /The classroom period changed/)
  assert.equal(psql('select jsonb_array_length(class_log) from public.students where id=1;'), afterLeaveCount)
  assert.equal(asUser(teacherA, `select ${markInClass}->'classLog'->(-1)->>'classroomStatus';`), 'present')
  assert.equal(asUser(teacherA, "select student_id from public.teacher_classroom_roster('a') order by student_id;"), '1\n3')
  assert.equal(asUser(teacherA, "select student_id from public.teacher_classroom_roster('b');"), '')
  assert.equal(asUser(teacherB, "select student_id from public.teacher_classroom_roster('b');"), '2')
  assert.equal(asUser(teacherB, "select student_id from public.teacher_classroom_roster('a');"), '')
  assert.equal(asUser(teacherA, 'select id from public.students order by id;'), '1\n3')
  assert.equal(asUser(teacherB, 'select id from public.students order by id;'), '2')
  assert.equal(asUser(principal, 'select id from public.students order by id;'), '1\n2\n3\n4')

  for (const studentId of [1, 3]) {
    asUser(teacherA, `select public.teacher_classroom_adjust_points('a', ${studentId}, 1, 'Quick +1', true, 2);`)
  }
  asUser(teacherA, "select public.teacher_classroom_adjust_points('a', 1, 2, 'Completed homework', true, 1);")
  assert.equal(asUser(teacherA, "select public.teacher_classroom_adjust_points('a', 1, -3, 'Physical aggression', true, 1)->>'next_reminders';"), '1')
  assert.equal(psql(`select string_agg(student_id || ':' || points_delta || ':' || event_type || ':' || reason, ',' order by id)
    from public.points_events where source_page = 'teaching' and staff_id = '${teacherA}';`),
    '1:1:award:Quick +1,3:1:award:Quick +1,1:2:award:Completed homework,1:-3:deduction:Physical aggression')
  assert.equal(psql('select reminders from public.students where id = 1;'), '1')
  assert.equal(asUser(teacherA, "select reminders from public.teacher_classroom_roster('a') where student_id = 1;"), '1')
  assert.equal(asUser(teacherA, "select public.teacher_classroom_adjust_points('a', 1, 5, 'Participation')->>'next_points';"), '15')
  assert.equal(asUser(teacherB, "select public.teacher_classroom_adjust_points('b', 2, -2, 'Class adjustment')->>'next_points';"), '10')
  asUser(teacherA, assertDenied("perform public.teacher_classroom_adjust_points('a', 2, 7, 'Wrong student')"))
  asUser(teacherB, assertDenied("perform public.teacher_classroom_adjust_points('a', 1, 7, 'Wrong class')"))
  asUser(teacherA, assertDenied("perform public.apply_points_event_tx(1, 10, 'Forged admin')"))
  asUser(teacherA, assertDenied("perform public.reverse_points_event_tx(1, 'Forged admin')"))
  asUser(teacherA, assertDenied("perform public.teacher_classroom_adjust_points('a', 4, 1, 'Archived')"))
  asUser(teacherB, assertDenied("perform public.apply_points_event_tx(1, 10, 'Forged admin')"))
  asUser(teacherA, assertDenied("insert into public.points_events (student_id, points_delta) values (1, 10)"))
  asUser(teacherA, assertDenied("perform public.save_dashboard_classroom_account(auth.uid(), 'admin', 'Teacher A', true, '{}', null, null)"))
  assert.equal(asUser(teacherA, 'update public.students set token_balance = 500 where id = 1 returning id;'), '')
  assert.equal(asUser(principal, 'select cost || chr(58) || stock from public.store_items where id = 5;'), '2:4')
  assert.equal(asUser(teacherA, 'select count(*) from public.points_events where student_id = 2;'), '0')
  assert.equal(asUser(principal, "select public.apply_points_event_tx(1, 2, 'Principal')->>'next_points';"), '17')
  assert.equal(psql('select token_balance from public.students where id in (1,2) order by id;'), '17\n10')
  assert.equal(psql("select staff_id || ':' || points_delta || ':' || reason from public.points_events where source_page = 'teacher-classroom' order by id;"),
    `${teacherA}:5:Participation\n${teacherB}:-2:Class adjustment`)

  psql(`
    set role service_role;
    select public.save_dashboard_classroom_account('${teacherA}', 'teacher', 'Teacher A', true, '{}', '{}', null);
  `)
  assert.equal(asUser(teacherA, 'select id from public.students;'), '')
  asUser(teacherA, assertDenied("perform public.teacher_classroom_adjust_points('a', 1, 1, 'Revoked')"))
  psql(`
    set role service_role;
    select public.save_dashboard_classroom_account('${teacherB}', 'rebbe', 'Teacher B', false, '{}', null, null);
  `)
  assert.equal(asUser(teacherB, 'select class_id from public.teacher_classroom_classes();'), '')
  asUser(teacherB, assertDenied("perform public.apply_points_event_tx(2, 10, 'Inactive user')"))
  asUser(register, "select public.redeem_store_purchase_tx(1, 5, 'Register', 'register', 'register-test-key');")
  assert.equal(psql('select token_balance from public.students where id = 1;'), '15')
  assert.equal(psql('select stock from public.store_items where id = 5;'), '3')
  console.log('Teacher classroom PostgreSQL checks passed.')
} finally {
  run(['rm', '-f', container])
}
