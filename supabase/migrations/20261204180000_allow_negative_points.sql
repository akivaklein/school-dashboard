-- Allow school points to go below zero (a deduction larger than the balance leaves a negative balance).
-- The canteen still refuses purchases a boy cannot afford: redeem_store_purchase_tx keeps its own check.
do $$
declare
  r record;
  v_def text;
  v_new text;
  v_changed integer := 0;
begin
  -- 1. Remove the "never below zero" floor when points are added or taken away.
  for r in
    select p.oid
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname, p.proname) in (
      ('teacher_classroom_private', 'apply_points_event_tx'),
      ('teacher_classroom_private', 'reverse_points_event_tx'),
      ('public', 'reverse_store_purchase_tx')
    )
  loop
    v_def := pg_get_functiondef(r.oid);
    v_new := regexp_replace(
      v_def,
      'greatest\(\s*0\s*,\s*(coalesce\(v_student\.token_balance, 0\)\s*\+[^;]*?)\)\s*;',
      '\1;', 'g');
    if v_new is distinct from v_def then
      execute v_new;
      v_changed := v_changed + 1;
    end if;
  end loop;

  -- 2. Remove the classroom "not enough points" block for deductions.
  for r in
    select p.oid
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'teacher_classroom_private' and p.proname = 'adjust_points'
  loop
    v_def := pg_get_functiondef(r.oid);
    v_new := regexp_replace(
      v_def,
      'if p_points_delta < 0 and v_balance < -\(p_points_delta::bigint\) then\s*raise exception ''The student does not have enough points\.'' using errcode = ''22023'';\s*end if;',
      '', 'g');
    if v_new is distinct from v_def then
      execute v_new;
      v_changed := v_changed + 1;
    end if;
  end loop;

  if v_changed < 3 then
    raise exception 'Expected to update at least 3 functions, updated %', v_changed;
  end if;
end $$;
