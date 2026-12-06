begin;

create or replace function public.shachris_undo_leave(
  p_session_id uuid,
  p_student_id bigint,
  p_revision integer,
  p_actor_name text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  session_row public.shachris_sessions;
  record_row public.shachris_student_records;
  before_record jsonb;
  happened_at timestamptz := clock_timestamp();
  clean_actor text := btrim(coalesce(p_actor_name, ''));
  interval_index integer;
  extra_index integer;
  left_at timestamptz;
  new_leaves jsonb;
  new_extra jsonb;
begin
  if auth.uid() is null or not public.dashboard_has_permission('attendance', 'edit') then
    raise exception 'Shachris editing denied';
  end if;
  if clean_actor = '' then raise exception 'Actor is required'; end if;

  select * into session_row from public.shachris_sessions where id = p_session_id for update;
  if session_row.id is null or session_row.voided_at is not null or session_row.started_at is null
    or session_row.session_date <> current_date then
    raise exception 'Undo requires today''s active Hodu session';
  end if;
  if session_row.milestone_times ? 'live-session-ended' then
    raise exception 'Live session ended. Use deliberate correction/history editing.';
  end if;

  select * into record_row from public.shachris_student_records
    where session_id = p_session_id and student_id = p_student_id for update;
  if record_row.student_id is null or record_row.revision is distinct from p_revision then
    raise exception 'Session changed. Reload before undoing.';
  end if;

  interval_index := jsonb_array_length(record_row.leave_intervals) - 1;
  if record_row.presence <> 'left' or interval_index < 0
    or record_row.leave_intervals->interval_index->>'returnedAt' is not null then
    raise exception 'Only a student who is currently out can have the departure undone';
  end if;

  left_at := (record_row.leave_intervals->interval_index->>'leftAt')::timestamptz;
  new_leaves := record_row.leave_intervals - interval_index;
  new_extra := record_row.extra_stay_intervals;
  extra_index := jsonb_array_length(new_extra) - 1;
  if extra_index >= 0 and new_extra->extra_index->>'endedAt' is not null
    and (new_extra->extra_index->>'endedAt')::timestamptz = left_at then
    new_extra := jsonb_set(new_extra, array[extra_index::text, 'endedAt'], 'null'::jsonb, false);
  end if;

  before_record := to_jsonb(record_row);
  update public.shachris_student_records
    set presence = 'present', leave_intervals = new_leaves, extra_stay_intervals = new_extra,
        revision = revision + 1, updated_by = auth.uid(), updated_by_name = clean_actor, updated_at = happened_at
    where session_id = p_session_id and student_id = p_student_id returning * into record_row;

  insert into public.shachris_events(session_id, student_id, event_type, detail, actor_name)
    values (p_session_id, p_student_id, 'leave-undone',
      jsonb_build_object('before', before_record, 'after', to_jsonb(record_row)), clean_actor);
  return to_jsonb(record_row);
end $$;

revoke all on function public.shachris_undo_leave(uuid, bigint, integer, text) from public, anon;
grant execute on function public.shachris_undo_leave(uuid, bigint, integer, text) to authenticated;

notify pgrst, 'reload schema';
commit;
