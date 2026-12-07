-- Security hardening (applied to the live database on 2026-12-07).
-- Goal: every table has two locks: (1) no permission for signed-out users, (2) row-level rules.
revoke all on table public.user_profiles from anon;
alter policy classes_delete_portal on public.classes to authenticated;
alter policy classes_insert_portal on public.classes to authenticated;
alter policy classes_select_portal on public.classes to authenticated;
alter policy classes_update_portal on public.classes to authenticated;
alter policy sac_delete_portal on public.student_additional_classes to authenticated;
alter policy sac_insert_portal on public.student_additional_classes to authenticated;
alter policy sac_select_portal on public.student_additional_classes to authenticated;
alter policy sac_update_portal on public.student_additional_classes to authenticated;
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid=p.pronamespace
           where n.nspname='public' and p.proname in ('clear_points_history_tx','redeem_store_purchase_tx','reverse_store_purchase_tx','student_notes_set_metadata')
  loop
    execute format('revoke execute on function %s from public, anon', r.sig);
    execute format('grant execute on function %s to authenticated, service_role', r.sig);
  end loop;
end $$;
