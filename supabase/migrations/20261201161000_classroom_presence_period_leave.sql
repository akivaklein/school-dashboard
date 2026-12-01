-- Carry forward an explicit departure when the classroom period rolls over.
create or replace function public.teacher_classroom_set_presence(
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
  v_latest_classroom_event jsonb;
  v_daily_status text;
  v_establish_arrival boolean;
  v_clear_departure boolean;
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
  if p_status is null or p_status not in ('present', 'unmarked')
    or (p_leave_reason is not null and (p_status <> 'unmarked'
      or p_leave_reason not in ('therapy', 'with-bt', 'menahel', 'unknown', 'other'))) then
    raise exception 'Invalid classroom presence transition.' using errcode = '22023';
  end if;

  v_log := coalesce(v_student.class_log, '[]'::jsonb);
  v_previous := coalesce(
    teacher_classroom_private.current_presence_log(v_log, v_key) -> (-1)->>'classroomStatus',
    'unmarked'
  );
  if p_session_key is distinct from v_key then
    -- A screen left open across a period change can still record a departure
    -- from its last recorded In Class state. Never replay an earlier event.
    select entry into v_latest_classroom_event
    from jsonb_array_elements(v_log) with ordinality as log(entry, ordinal)
    where entry->>'type' = 'classroom-attendance'
    order by ordinal desc limit 1;
    if p_status <> 'unmarked' or p_leave_reason is null or p_session_key is null
      or split_part(p_session_key, ':', 1) <> split_part(v_key, ':', 1)
      or v_latest_classroom_event->>'classroomSessionKey' is distinct from p_session_key
      or v_latest_classroom_event->>'classroomStatus' is distinct from 'present' then
      raise exception 'The classroom period changed. Refresh and try again.' using errcode = '22023';
    end if;
    v_previous := 'present';
  end if;
  v_daily_status := coalesce(lower(btrim(v_student.daily_status)), '');
  v_establish_arrival := p_status = 'present' and v_daily_status not in ('present', 'late');
  v_clear_departure := p_status = 'present'
    and v_student.departure_details is not null and v_student.departure_details <> 'null'::jsonb;

  if p_status <> v_previous or v_establish_arrival or v_clear_departure
    or (p_status = 'present' and coalesce(lower(btrim(v_student.status)), '') <> 'present') then
    v_staff_name := coalesce(v_staff_name, 'Teacher');
    v_audit := jsonb_build_object('time', to_char(v_now at time zone 'America/New_York', 'HH24:MI'),
      'staffId', v_user_id::text, 'staffName', v_staff_name, 'recordedAt', v_now);
    if p_status = 'present' then
      v_student.status := 'present';
      v_student.with_staff := null;
      if v_clear_departure then
        v_student.departure_details := null;
        v_log := v_log || jsonb_build_array(v_audit || jsonb_build_object(
          'type', 'departure-cleared',
          'note', 'Current departure cleared after return to class, recorded by ' || v_staff_name
        ));
      end if;
      if v_establish_arrival then
        v_student.daily_status := 'present';
        v_log := v_log || jsonb_build_array(v_audit || jsonb_build_object(
          'type', 'attendance-update', 'attendanceStatus', 'present',
          'note', 'Attendance marked present from My Classroom by ' || v_staff_name
        ));
      end if;
    else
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
    end if;

    v_log := v_log || jsonb_build_array(v_audit || jsonb_build_object(
      'type', 'classroom-attendance', 'classroomSessionKey', v_key, 'classroomStatus', p_status,
      'note', 'Classroom attendance marked ' || p_status || ' by ' || v_staff_name
    ));
    update public.students set class_log = v_log, status = v_student.status,
      daily_status = v_student.daily_status, with_staff = v_student.with_staff,
      departure_details = v_student.departure_details
    where id = p_student_id;
  end if;
  return jsonb_build_object('sessionKey', v_key, 'status', v_student.status, 'dailyStatus', v_student.daily_status,
    'departed', v_student.departure_details is not null and v_student.departure_details <> 'null'::jsonb,
    'classLog', teacher_classroom_private.current_presence_log(v_log, v_key));
end
$$;
