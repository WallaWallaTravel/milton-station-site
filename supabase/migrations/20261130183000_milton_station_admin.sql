-- Milton Station admin, business settings, and Oregon resale certificates.
-- Idempotent. Safe to run more than once on the shared Walla Walla Travel project.
-- Every new object is prefixed milton_station_. RLS is enabled on every new table.
-- The first owner is NOT created here. Run supabase/snippets/milton_station_owner.sql
-- after the owner's Auth user exists, and replace the placeholder email first.

create schema if not exists milton_station_private;

revoke all on schema milton_station_private from public;
revoke all on schema milton_station_private from anon;
grant usage on schema milton_station_private to authenticated, service_role;

-- The helper functions are created before their tables. Skip the create-time
-- body check; the tables exist before any policy or trigger calls them.
set check_function_bodies = off;

-- Current user is a Milton Station admin. Security definer so policies can read
-- the admin list without recursive RLS. The schema is not exposed by the Data API.
create or replace function milton_station_private.milton_station_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.milton_station_admins
    where user_id = (select auth.uid())
  );
$$;

create or replace function milton_station_private.milton_station_is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.milton_station_admins
    where user_id = (select auth.uid())
      and role = 'owner'
  );
$$;

revoke all on function milton_station_private.milton_station_is_admin() from public, anon;
revoke all on function milton_station_private.milton_station_is_owner() from public, anon;
grant execute on function milton_station_private.milton_station_is_admin() to authenticated, service_role;
grant execute on function milton_station_private.milton_station_is_owner() to authenticated, service_role;

create or replace function milton_station_private.milton_station_touch_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Keeps role and identity changes in the owner's hands, and always leaves one owner.
create or replace function milton_station_private.milton_station_admins_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  actor_is_owner boolean;
  other_owners integer;
begin
  if tg_op = 'INSERT' then
    new.email := lower(btrim(new.email));
    return new;
  end if;

  select exists (
    select 1
    from public.milton_station_admins
    where user_id = actor
      and role = 'owner'
  ) into actor_is_owner;

  if tg_op = 'UPDATE' then
    if new.user_id is distinct from old.user_id then
      raise exception 'user_id cannot be changed';
    end if;
    new.email := lower(btrim(new.email));
    new.created_at := old.created_at;

    if actor is not null and not actor_is_owner then
      if old.user_id is distinct from actor then
        raise exception 'You can only edit your own profile';
      end if;
      if new.role is distinct from old.role or new.email is distinct from old.email then
        raise exception 'Only an owner can change role or email';
      end if;
    end if;

    if old.role = 'owner' and new.role is distinct from 'owner' then
      select count(*) into other_owners
      from public.milton_station_admins
      where role = 'owner'
        and user_id <> old.user_id;
      if other_owners < 1 then
        raise exception 'Keep at least one owner';
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if actor is not null and not coalesce(actor_is_owner, false) then
      raise exception 'Only an owner can remove an admin';
    end if;
    if actor is not null and old.user_id = actor then
      raise exception 'You cannot remove yourself';
    end if;
    if old.role = 'owner' then
      select count(*) into other_owners
      from public.milton_station_admins
      where role = 'owner'
        and user_id <> old.user_id;
      if other_owners < 1 then
        raise exception 'Keep at least one owner';
      end if;
    end if;
    return old;
  end if;

  return null;
end;
$$;

revoke all on function milton_station_private.milton_station_touch_updated_at() from public, anon;
revoke all on function milton_station_private.milton_station_admins_guard() from public, anon;
grant execute on function milton_station_private.milton_station_touch_updated_at() to authenticated, service_role;
grant execute on function milton_station_private.milton_station_admins_guard() to authenticated, service_role;

-- Service-role only. Edge functions use this when an invitee already has an Auth user
-- on this shared project. Not granted to anon or authenticated.
create or replace function public.milton_station_auth_user_id(lookup_email text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id
  from auth.users
  where lower(email) = lower(btrim(lookup_email))
  limit 1;
$$;

revoke all on function public.milton_station_auth_user_id(text) from public, anon, authenticated;
grant execute on function public.milton_station_auth_user_id(text) to service_role;

comment on function public.milton_station_auth_user_id(text) is
  'Service-role lookup of auth.users.id by email for Milton Station admin invites.';

set check_function_bodies = on;

create table if not exists public.milton_station_admins (
  user_id uuid primary key references auth.users (id) on delete restrict,
  email text not null,
  role text not null,
  display_name text not null default '',
  title text not null default '',
  signature_png text,
  signature_kind text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint milton_station_admins_role_check check (role in ('owner', 'admin')),
  constraint milton_station_admins_signature_kind_check check (
    signature_kind is null or signature_kind in ('typed', 'drawn')
  ),
  constraint milton_station_admins_signature_size_check check (
    signature_png is null or char_length(signature_png) <= 500000
  ),
  constraint milton_station_admins_email_check check (
    email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  constraint milton_station_admins_name_length_check check (
    char_length(display_name) <= 120
    and char_length(title) <= 80
  )
);

create unique index if not exists milton_station_admins_email_key
  on public.milton_station_admins (lower(email));

drop trigger if exists milton_station_admins_guard on public.milton_station_admins;
create trigger milton_station_admins_guard
  before insert or update or delete on public.milton_station_admins
  for each row execute function milton_station_private.milton_station_admins_guard();

drop trigger if exists milton_station_admins_touch on public.milton_station_admins;
create trigger milton_station_admins_touch
  before update on public.milton_station_admins
  for each row execute function milton_station_private.milton_station_touch_updated_at();

alter table public.milton_station_admins enable row level security;

drop policy if exists milton_station_admins_select on public.milton_station_admins;
create policy milton_station_admins_select
  on public.milton_station_admins
  for select
  to authenticated
  using ((select milton_station_private.milton_station_is_admin()));

drop policy if exists milton_station_admins_update on public.milton_station_admins;
create policy milton_station_admins_update
  on public.milton_station_admins
  for update
  to authenticated
  using (
    (select milton_station_private.milton_station_is_admin())
    and (
      user_id = (select auth.uid())
      or (select milton_station_private.milton_station_is_owner())
    )
  )
  with check (
    (select milton_station_private.milton_station_is_admin())
    and (
      user_id = (select auth.uid())
      or (select milton_station_private.milton_station_is_owner())
    )
  );

-- Inserts and deletes go through the service-role edge functions (invite / remove).
-- No insert or delete policy is granted to authenticated or anon.

revoke all on table public.milton_station_admins from public, anon;
grant select, update on table public.milton_station_admins to authenticated;
grant select, insert, update, delete on table public.milton_station_admins to service_role;

comment on table public.milton_station_admins is
  'People allowed into the Milton Station admin area. Role is owner or admin.';

create table if not exists public.milton_station_business_settings (
  id smallint primary key default 1,
  purchaser_name text not null,
  registry_number text not null,
  address text not null,
  phone text not null,
  only_oregon_location boolean not null default true,
  property_sold text not null,
  default_goods_description text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  constraint milton_station_business_settings_singleton check (id = 1),
  constraint milton_station_business_settings_lengths check (
    char_length(purchaser_name) between 1 and 160
    and char_length(registry_number) between 1 and 40
    and char_length(address) between 1 and 240
    and char_length(phone) between 1 and 40
    and char_length(property_sold) between 1 and 800
    and char_length(default_goods_description) between 1 and 2000
  )
);

drop trigger if exists milton_station_business_settings_touch on public.milton_station_business_settings;
create trigger milton_station_business_settings_touch
  before update on public.milton_station_business_settings
  for each row execute function milton_station_private.milton_station_touch_updated_at();

alter table public.milton_station_business_settings enable row level security;

drop policy if exists milton_station_business_settings_select on public.milton_station_business_settings;
create policy milton_station_business_settings_select
  on public.milton_station_business_settings
  for select
  to authenticated
  using ((select milton_station_private.milton_station_is_admin()));

drop policy if exists milton_station_business_settings_update on public.milton_station_business_settings;
create policy milton_station_business_settings_update
  on public.milton_station_business_settings
  for update
  to authenticated
  using ((select milton_station_private.milton_station_is_admin()))
  with check ((select milton_station_private.milton_station_is_admin()));

revoke all on table public.milton_station_business_settings from public, anon;
grant select, update on table public.milton_station_business_settings to authenticated;
grant select, insert, update, delete on table public.milton_station_business_settings to service_role;

comment on table public.milton_station_business_settings is
  'Singleton purchaser details printed on Oregon Form 150-800-002.';

-- Keep in sync with BUSINESS_DEFAULTS in assets/admin/config.js.
insert into public.milton_station_business_settings (
  id,
  purchaser_name,
  registry_number,
  address,
  phone,
  only_oregon_location,
  property_sold,
  default_goods_description
) values (
  1,
  'Milton Station LLC',
  '265247396',
  '85462 Hwy 11, Milton-Freewater, OR 97862',
  '(541) 809-1630',
  true,
  $property$General merchandise for resale, including consumer electronics, home goods, apparel, tools, and other tangible goods purchased from liquidation, overstock, and similar suppliers.$property$,
  $goods$Tangible personal property purchased for resale in the ordinary course of business, including consumer electronics, home goods, apparel, tools, and other general merchandise obtained from B-Stock, overstock, and liquidation suppliers.$goods$
)
on conflict (id) do nothing;

create table if not exists public.milton_station_certificates (
  id uuid primary key default gen_random_uuid(),
  vendor_name text not null,
  vendor_email text not null,
  vendor_address text not null default '',
  vendor_account text not null default '',
  goods_description text not null,
  blanket boolean not null default false,
  signer_name text not null,
  signer_title text not null,
  signed_on date not null,
  form_snapshot jsonb not null,
  pdf_path text not null,
  sent_status text not null default 'saved',
  sent_at timestamptz,
  send_count integer not null default 0,
  resend_id text,
  sent_error text,
  created_by uuid not null references auth.users (id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint milton_station_certificates_status_check check (sent_status in ('saved', 'sent', 'failed')),
  constraint milton_station_certificates_pdf_path_check check (pdf_path = (id::text || '.pdf')),
  constraint milton_station_certificates_email_check check (
    vendor_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  constraint milton_station_certificates_lengths_check check (
    char_length(vendor_name) between 1 and 200
    and char_length(goods_description) between 1 and 4000
    and char_length(signer_name) between 1 and 120
    and char_length(signer_title) between 1 and 80
    and char_length(vendor_address) <= 300
    and char_length(vendor_account) <= 80
    and char_length(coalesce(sent_error, '')) <= 500
  ),
  constraint milton_station_certificates_snapshot_check check (
    jsonb_typeof(form_snapshot) = 'object'
    and octet_length(form_snapshot::text) < 20000
  ),
  constraint milton_station_certificates_send_count_check check (send_count >= 0)
);

create index if not exists milton_station_certificates_created_at_idx
  on public.milton_station_certificates (created_at desc);

create index if not exists milton_station_certificates_created_by_idx
  on public.milton_station_certificates (created_by);

drop trigger if exists milton_station_certificates_touch on public.milton_station_certificates;
create trigger milton_station_certificates_touch
  before update on public.milton_station_certificates
  for each row execute function milton_station_private.milton_station_touch_updated_at();

alter table public.milton_station_certificates enable row level security;

drop policy if exists milton_station_certificates_select on public.milton_station_certificates;
create policy milton_station_certificates_select
  on public.milton_station_certificates
  for select
  to authenticated
  using ((select milton_station_private.milton_station_is_admin()));

-- Admins can file a certificate. They cannot mark it sent; the edge function does that.
drop policy if exists milton_station_certificates_insert on public.milton_station_certificates;
create policy milton_station_certificates_insert
  on public.milton_station_certificates
  for insert
  to authenticated
  with check (
    (select milton_station_private.milton_station_is_admin())
    and created_by = (select auth.uid())
    and pdf_path = (id::text || '.pdf')
    and sent_status = 'saved'
    and sent_at is null
    and send_count = 0
    and resend_id is null
  );

revoke all on table public.milton_station_certificates from public, anon;
grant select, insert on table public.milton_station_certificates to authenticated;
grant select, insert, update, delete on table public.milton_station_certificates to service_role;

comment on table public.milton_station_certificates is
  'Oregon resale certificates prepared by Milton Station admins.';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'milton_station_certificates',
  'milton_station_certificates',
  false,
  10485760,
  array['application/pdf']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists milton_station_certificates_storage_read on storage.objects;
create policy milton_station_certificates_storage_read
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'milton_station_certificates'
    and (select milton_station_private.milton_station_is_admin())
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
  );

drop policy if exists milton_station_certificates_storage_insert on storage.objects;
create policy milton_station_certificates_storage_insert
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'milton_station_certificates'
    and (select milton_station_private.milton_station_is_admin())
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
  );

drop policy if exists milton_station_certificates_storage_update on storage.objects;
create policy milton_station_certificates_storage_update
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id = 'milton_station_certificates'
    and (select milton_station_private.milton_station_is_admin())
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
  )
  with check (
    bucket_id = 'milton_station_certificates'
    and (select milton_station_private.milton_station_is_admin())
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'
  );
