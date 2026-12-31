-- supabase/migrations/001_hardening.sql
-- Hardening migration for CM Invoice:
--   1. Tenant isolation (user_id + strict RLS policies)
--   2. updated_at triggers + unique(user_id, invoice_number)
--   3. sync_tombstones table + delete triggers for offline sync
--   4. Shared incentive_slabs configuration table (admin write, authenticated read)
--   5. Server-side salted TFA PIN RPCs (using pgcrypto)
--   6. Admin audit logs table
--   7. Private storage policies guidance
--
-- Review and run in Supabase SQL Editor against your project after backing up data.

create extension if not exists "pgcrypto";
create extension if not exists "uuid-ossp";

-- ── 1. Ensure columns exist on core tables ───────────────────────────────────
alter table public.vendor_profiles
  add column if not exists user_id uuid references auth.users(id) on delete cascade default auth.uid(),
  add column if not exists vendor_code text,
  add column if not exists vendor_address text;

alter table public.invoices
  add column if not exists user_id uuid references auth.users(id) on delete cascade default auth.uid(),
  add column if not exists vendor_name text,
  add column if not exists vendor_address text,
  add column if not exists vendor_gstin text,
  add column if not exists vendor_stamp_url text,
  add column if not exists scheme_name text,
  add column if not exists tenure integer,
  add column if not exists loan_amount numeric(12,2),
  add column if not exists addons jsonb default '[]'::jsonb,
  add column if not exists insurance_eligible boolean;

-- Backfill vendor_code from legacy `address` when it matches a dealer code
update public.vendor_profiles
set vendor_code = upper(trim(address))
where vendor_code is null and address ~* '^[A-Z]{2,6}\d{4,10}$';

-- ── 2. updated_at auto-maintenance trigger ───────────────────────────────────
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_vendor_profiles_updated_at on public.vendor_profiles;
create trigger trg_vendor_profiles_updated_at
  before update on public.vendor_profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_invoices_updated_at on public.invoices;
create trigger trg_invoices_updated_at
  before update on public.invoices
  for each row execute function public.set_updated_at();

-- Recommended after backfilling user_id on all legacy rows:
-- alter table public.vendor_profiles alter column user_id set not null;
-- alter table public.invoices alter column user_id set not null;
-- create unique index if not exists idx_invoices_user_number on public.invoices(user_id, invoice_number);

-- ── 2b. Performance & low-egress delta-sync indexes ──────────────────────────
create index if not exists idx_invoices_user_updated_id on public.invoices(user_id, updated_at asc, id asc);
create index if not exists idx_invoices_user_date on public.invoices(user_id, invoice_date desc);
create index if not exists idx_invoices_user_mobile on public.invoices(user_id, customer_mobile);
create index if not exists idx_invoices_user_imei on public.invoices(user_id, lower(imei_serial));
create index if not exists idx_vendor_profiles_user_updated_id on public.vendor_profiles(user_id, updated_at asc, id asc);

-- ── 3. Replace permissive using(true) RLS with tenant-scoped policies ────────
alter table public.vendor_profiles enable row level security;
alter table public.invoices enable row level security;

drop policy if exists "Authenticated users can manage vendor profiles" on public.vendor_profiles;
drop policy if exists "vendor_profiles_owner_all" on public.vendor_profiles;
create policy "vendor_profiles_owner_all"
  on public.vendor_profiles for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Authenticated users can manage invoices" on public.invoices;
drop policy if exists "invoices_owner_all" on public.invoices;
create policy "invoices_owner_all"
  on public.invoices for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- ── 4. Offline sync tombstones ───────────────────────────────────────────────
create table if not exists public.sync_tombstones (
  seq bigserial primary key,
  user_id uuid not null,
  table_name text not null,
  row_id uuid not null,
  deleted_at timestamptz not null default now()
);
create index if not exists idx_tombstones_user_seq on public.sync_tombstones(user_id, seq);

alter table public.sync_tombstones enable row level security;
drop policy if exists "tombstones_owner_read" on public.sync_tombstones;
create policy "tombstones_owner_read"
  on public.sync_tombstones for select
  to authenticated
  using (auth.uid() = user_id);

create or replace function public.record_sync_tombstone()
returns trigger language plpgsql security definer as $$
begin
  if old.user_id is not null then
    insert into public.sync_tombstones (user_id, table_name, row_id)
    values (old.user_id, tg_table_name, old.id);
  end if;
  return old;
end;
$$;

drop trigger if exists trg_invoices_tombstone on public.invoices;
create trigger trg_invoices_tombstone
  after delete on public.invoices
  for each row execute function public.record_sync_tombstone();

drop trigger if exists trg_vendor_profiles_tombstone on public.vendor_profiles;
create trigger trg_vendor_profiles_tombstone
  after delete on public.vendor_profiles
  for each row execute function public.record_sync_tombstone();

-- ── 5. Shared incentive slabs configuration ──────────────────────────────────
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;
drop policy if exists "app_settings_read_auth" on public.app_settings;
create policy "app_settings_read_auth"
  on public.app_settings for select
  to authenticated
  using (true);

drop policy if exists "app_settings_admin_write" on public.app_settings;
create policy "app_settings_admin_write"
  on public.app_settings for all
  to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true))
  with check (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true));

-- ── 6. Admin audit logs ──────────────────────────────────────────────────────
create table if not exists public.admin_audit_logs (
  id uuid primary key default uuid_generate_v4(),
  admin_id uuid not null references auth.users(id),
  action text not null,
  target_user_id uuid,
  metadata jsonb default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.admin_audit_logs enable row level security;
drop policy if exists "audit_logs_admin_read" on public.admin_audit_logs;
create policy "audit_logs_admin_read"
  on public.admin_audit_logs for select
  to authenticated
  using (exists (select 1 from public.profiles p where p.id = auth.uid() and p.is_admin = true));

-- ── 7. Server-side salted TFA PIN RPCs (revokes client read of pin_hash) ─────
-- After enabling these RPCs, revoke direct SELECT on pin_hash and direct UPDATE on TFA columns from authenticated.
create or replace function public.setup_tfa_pin(p_pin text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  if p_pin !~ '^\d{6}$' then raise exception 'PIN must be exactly 6 digits'; end if;
  update public.profiles
  set tfa_enabled = true,
      pin_hash = crypt(p_pin, gen_salt('bf', 10)),
      last_tfa_verified = now(),
      failed_tfa_attempts = 0,
      pin_locked_until = null
  where id = v_uid;
  return true;
end;
$$;

create or replace function public.verify_tfa_pin(p_pin text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_prof record;
  v_attempts integer;
begin
  if v_uid is null then raise exception 'Unauthorized'; end if;
  select pin_hash, failed_tfa_attempts, pin_locked_until
    into v_prof from public.profiles where id = v_uid for update;
  if v_prof.pin_locked_until is not null and now() < v_prof.pin_locked_until then
    return jsonb_build_object('ok', false, 'locked_until', v_prof.pin_locked_until, 'error', 'PIN locked');
  end if;
  if v_prof.pin_hash is null or crypt(p_pin, v_prof.pin_hash) <> v_prof.pin_hash then
    v_attempts := coalesce(v_prof.failed_tfa_attempts, 0) + 1;
    update public.profiles
    set failed_tfa_attempts = v_attempts,
        pin_locked_until = case when v_attempts >= 5 then now() + interval '15 minutes' else null end
    where id = v_uid;
    return jsonb_build_object('ok', false, 'attempts', v_attempts, 'error', 'Incorrect PIN');
  end if;
  update public.profiles
  set last_tfa_verified = now(),
      failed_tfa_attempts = 0,
      pin_locked_until = null
  where id = v_uid;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.disable_tfa_pin(p_pin text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_res jsonb;
begin
  v_res := public.verify_tfa_pin(p_pin);
  if coalesce((v_res->>'ok')::boolean, false) is not true then
    return v_res;
  end if;
  update public.profiles
  set tfa_enabled = false,
      pin_hash = null,
      last_tfa_verified = null,
      failed_tfa_attempts = 0,
      pin_locked_until = null
  where id = auth.uid();
  return jsonb_build_object('ok', true);
end;
$$;

-- ── 8. Storage hardening (run manually in Storage policies) ──────────────────
-- update storage.buckets set public = false where id = 'delivery-orders';
-- create policy "do_owner_access" on storage.objects for all to authenticated
--   using (bucket_id = 'delivery-orders' and (storage.foldername(name))[1] = auth.uid()::text)
--   with check (bucket_id = 'delivery-orders' and (storage.foldername(name))[1] = auth.uid()::text);
-- create policy "stamps_owner_write" on storage.objects for insert to authenticated
--   with check (bucket_id = 'stamps' and (storage.foldername(name))[1] = auth.uid()::text);
