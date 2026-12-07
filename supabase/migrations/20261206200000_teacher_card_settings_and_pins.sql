create table if not exists public.teacher_card_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create table if not exists public.register_pins (
  user_id uuid primary key,
  display_name text,
  pin text not null check (pin ~ '^[0-9]{4}$'),
  updated_at timestamptz not null default now()
);
alter table public.teacher_card_settings enable row level security;
alter table public.register_pins enable row level security;
revoke all on public.teacher_card_settings from public, anon, authenticated;
revoke all on public.register_pins from public, anon, authenticated;
grant select, insert, update on public.teacher_card_settings to authenticated;
grant select, insert, update on public.register_pins to authenticated;
create policy teacher_card_settings_admin_select on public.teacher_card_settings for select to authenticated using (public.dashboard_current_role() = 'admin');
create policy teacher_card_settings_admin_insert on public.teacher_card_settings for insert to authenticated with check (public.dashboard_current_role() = 'admin');
create policy teacher_card_settings_admin_update on public.teacher_card_settings for update to authenticated using (public.dashboard_current_role() = 'admin') with check (public.dashboard_current_role() = 'admin');
create policy register_pins_admin_select on public.register_pins for select to authenticated using (public.dashboard_current_role() = 'admin');
create policy register_pins_admin_insert on public.register_pins for insert to authenticated with check (public.dashboard_current_role() = 'admin');
create policy register_pins_admin_update on public.register_pins for update to authenticated using (public.dashboard_current_role() = 'admin') with check (public.dashboard_current_role() = 'admin');
