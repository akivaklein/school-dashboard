-- Finishing a class (or starting a fresh one) clears every student's In Class marker for the
-- current class time slot. Students stay present in school; only classroom attendance resets.
-- Until now the marker was keyed by date and period only, so finishing and restarting a class
-- in the same period brought back the previous boys as already In Class.

create or replace function teacher_classroom_private.clear_class_presence(p_class_id text, p_staff uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_key text := teacher_classroom_private.presence_session_key(statement_timestamp());
begin
  update public.students s
  set class_log = coalesce(s.class_log, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
    'type', 'classroom-attendance',
    'classroomSessionKey', v_key,
    'classroomStatus', 'unmarked',
    'note', 'Class session reset',
    'time', to_char(statement_timestamp() at time zone 'America/New_York', 'HH24:MI'),
    'staffId', p_staff::text,
    'recordedAt', statement_timestamp()
  ))
  where s.archived_at is null
    and (
      exists (select 1 from public.student_class_assignments a where a.student_id = s.id and a.class_id = p_class_id)
      or exists (select 1 from public.student_additional_classes c where c.student_id = s.id and c.class_id = p_class_id)
    )
    and ((teacher_classroom_private.current_presence_log(coalesce(s.class_log, '[]'::jsonb), v_key) -> (-1)) ->> 'classroomStatus') = 'present';
end
$$;
revoke all on function teacher_classroom_private.clear_class_presence(text, uuid) from public, anon, authenticated;

create or replace function public.teacher_classroom_session(p_action text, p_class_id text default null, p_session_id uuid default null)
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
      perform teacher_classroom_private.clear_class_presence(p_class_id, v_staff);
      elsif v_session.class_id <> p_class_id then
        raise exception 'Finish your active class before starting another.';
      end if;
    elsif p_action in ('next', 'finish') then
      if v_session.id is null or v_session.id is distinct from p_session_id or v_session.class_id <> p_class_id then
        raise exception 'This classroom session is no longer active.';
      end if;
      if p_action = 'finish' then
        update teacher_classroom_private.class_sessions set ended_at=now() where id=v_session.id;
      perform teacher_classroom_private.clear_class_presence(v_session.class_id, v_staff);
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
