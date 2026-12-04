alter table public.store_items add column if not exists one_per_day boolean not null default false;

create or replace function public.enforce_store_item_one_per_day()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from public.store_items i where i.id = new.item_id and i.one_per_day) then
    perform pg_advisory_xact_lock(hashtext('one-per-day:' || new.student_id::text || ':' || new.item_id::text));
    if exists (
      select 1 from public.store_redemptions r
      where r.student_id = new.student_id
        and r.item_id = new.item_id
        and r.reversed_at is null
        and (r.created_at at time zone 'America/New_York')::date = (now() at time zone 'America/New_York')::date
    ) then
      raise exception 'This item is limited to one per student per day. Try again tomorrow.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_store_item_one_per_day() from public, anon, authenticated;

drop trigger if exists store_redemption_one_per_day on public.store_redemptions;
create trigger store_redemption_one_per_day
  before insert on public.store_redemptions
  for each row execute function public.enforce_store_item_one_per_day();
