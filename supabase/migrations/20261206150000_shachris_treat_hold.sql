-- Shachris: let staff flag a present student as "no treat today" (behavior), with an audited reason.
-- Adds columns to shachris_student_records and one function. Nothing is deleted or rewritten.
begin;

alter table public.shachris_student_records
  add column if not exists treat_withheld boolean not null default false,
  add column if not exists treat_withheld_reason text,
  add column if not exists treat_withheld_note text not null default '',
  add column if not exists treat_withheld_at timestamptz,
  add column if not exists treat_withheld_by_name text not null default '';

alter table public.shachris_student_records
  drop constraint if exists shachris_treat_withheld_reason_check;
alter table public.shachris_student_records
  add constraint shachris_treat_withheld_reason_check
  check (treat_withheld_reason is null or treat_withheld_reason in ('talking', 'not_davening', 'other'));

create or replace function public.shachris_set_treat_hold(
  p_session_id uuid,
  p_student_id bigint,
  p_revision integer,
  p_withheld boolean,
  p_reason text,
  p_note text,
  p_actor_name text
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  session_row public.shachris_sessions;
  record_row public.shachris_student_records;
  before_record jsonb;
  happened_at timestamptz := clock_timestamp();
  clean_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  clean_note text := btrim(coalesce(p_note, ''));
  clean_actor text := btrim(coalesce(p_actor_name, ''));
begin
  if auth.uid() is null or not public.dashboard_has_permission('attendance', 'edit') then
    raise exception 'Shachris editing denied';
  end if;
  if clean_actor = '' then raise exception 'Actor is required'; end if;
  if p_withheld is null then raise exception 'Choose whether to withhold the treat'; end if;
  if length(clean_note) > 500 then raise exception 'Treat note is too long'; end if;
  if p_withheld then
    if clean_reason is null or clean_reason not in ('talking', 'not_davening', 'other') then
      raise exception 'Choose a reason for withholding the treat';
    end if;
    if clean_reason = 'other' and clean_note = '' then
      raise exception 'Add a note when the reason is Other';
    end if;
  end if;

  select * into session_row from public.shachris_sessions where id = p_session_id for update;
  if session_row.id is null or session_row.voided_at is not null or session_row.started_at is null
    or session_row.session_date <> current_date then
    raise exception 'Treat flag requires today''s active Hodu session';
  end if;
  if session_row.milestone_times ? 'live-session-ended' then
    raise exception 'Live session ended. Use deliberate correction/history editing.';
  end if;

  select * into record_row from public.shachris_student_records
    where session_id = p_session_id and student_id = p_student_id for update;
  if record_row.student_id is null or record_row.revision is distinct from p_revision then
    raise exception 'Session changed. Reload before flagging.';
  end if;
  if record_row.presence not in ('present', 'left') then
    raise exception 'Only a student who attended can be flagged';
  end if;

  before_record := to_jsonb(record_row);
  update public.shachris_student_records
    set treat_withheld = p_withheld,
        treat_withheld_reason = case when p_withheld then clean_reason else null end,
        treat_withheld_note = case when p_withheld then clean_note else '' end,
        treat_withheld_at = case when p_withheld then happened_at else null end,
        treat_withheld_by_name = case when p_withheld then clean_actor else '' end,
        revision = revision + 1, updated_by = auth.uid(), updated_by_name = clean_actor, updated_at = happened_at
    where session_id = p_session_id and student_id = p_student_id returning * into record_row;

  insert into public.shachris_events(session_id, student_id, event_type, detail, actor_name)
    values (p_session_id, p_student_id,
      case when p_withheld then 'treat-withheld' else 'treat-restored' end,
      jsonb_build_object('reason', clean_reason, 'note', clean_note, 'before', before_record, 'after', to_jsonb(record_row)),
      clean_actor);
  return to_jsonb(record_row);
end $$;

revoke all on function public.shachris_set_treat_hold(uuid, bigint, integer, boolean, text, text, text) from public, anon;
grant execute on function public.shachris_set_treat_hold(uuid, bigint, integer, boolean, text, text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
