-- Package handoffs for Milton Station.
-- Idempotent. Safe to run more than once on the shared Walla Walla Travel project.
-- Apply after 20261130183000_milton_station_admin.sql.
-- Every new object is prefixed milton_station_. RLS stays on.
--
-- Who handled a package is auth.uid(), written by the BEFORE trigger below.
-- A client-supplied handler id, name, or email is overwritten. Helpers can insert
-- and can read only their own rows. They cannot update. Owners can correct details
-- and void. Authenticated users have no delete grant; a void keeps the row.

create schema if not exists milton_station_private;

revoke all on schema milton_station_private from public;
revoke all on schema milton_station_private from anon;
grant usage on schema milton_station_private to authenticated, service_role;

-- Owner or admin. Helpers are staff, but they are not admins: certificate,
-- settings, storage, and the staff list stay behind this check.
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
      and role in ('owner', 'admin')
  );
$$;

create or replace function milton_station_private.milton_station_is_staff()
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
      and role in ('owner', 'admin', 'helper')
  );
$$;

revoke all on function milton_station_private.milton_station_is_admin() from public, anon;
revoke all on function milton_station_private.milton_station_is_staff() from public, anon;
grant execute on function milton_station_private.milton_station_is_admin() to authenticated, service_role;
grant execute on function milton_station_private.milton_station_is_staff() to authenticated, service_role;

comment on function milton_station_private.milton_station_is_admin() is
  'True when the current user is a Milton Station owner or admin. Helpers are excluded.';

comment on function milton_station_private.milton_station_is_staff() is
  'True when the current user is a Milton Station owner, admin, or helper.';

alter table public.milton_station_admins
  drop constraint if exists milton_station_admins_role_check;

alter table public.milton_station_admins
  add constraint milton_station_admins_role_check
  check (role in ('owner', 'admin', 'helper'));

comment on table public.milton_station_admins is
  'People allowed into the Milton Station admin area. Role is owner, admin, or helper.';

-- Helpers must be able to read their own row (so the app knows their role)
-- and must not be able to read anyone else's.
drop policy if exists milton_station_admins_select on public.milton_station_admins;
create policy milton_station_admins_select
  on public.milton_station_admins
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (select milton_station_private.milton_station_is_admin())
  );

create table if not exists public.milton_station_handoffs (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null,
  package_count integer not null,
  tracking_hint text,
  notes text,
  id_checked boolean not null default false,
  handed_at timestamptz not null default now(),
  handler_user_id uuid not null references public.milton_station_admins (user_id) on delete restrict,
  handler_name text not null,
  handler_email text not null,
  voided_at timestamptz,
  voided_by uuid references public.milton_station_admins (user_id) on delete restrict,
  voided_by_name text,
  void_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint milton_station_handoffs_customer_check check (
    char_length(customer_name) between 1 and 120
  ),
  constraint milton_station_handoffs_package_count_check check (
    package_count between 1 and 200
  ),
  constraint milton_station_handoffs_tracking_check check (
    tracking_hint is null or char_length(tracking_hint) between 1 and 80
  ),
  constraint milton_station_handoffs_notes_check check (
    notes is null or char_length(notes) between 1 and 500
  ),
  constraint milton_station_handoffs_handler_snapshot_check check (
    char_length(handler_name) between 1 and 254
    and char_length(handler_email) between 3 and 254
    and handler_email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  -- Upper bound on handed_at uses now(), which a CHECK constraint cannot call.
  -- The trigger enforces "not in the future."
  constraint milton_station_handoffs_time_check check (
    handed_at >= timestamptz '2024-01-01 00:00:00+00'
  ),
  constraint milton_station_handoffs_void_check check (
    (
      voided_at is null
      and voided_by is null
      and voided_by_name is null
      and void_reason is null
    )
    or (
      voided_at is not null
      and voided_by is not null
      and voided_by_name is not null
      and void_reason is not null
      and char_length(void_reason) between 1 and 300
    )
  )
);

create index if not exists milton_station_handoffs_handed_at_idx
  on public.milton_station_handoffs (handed_at desc);

create index if not exists milton_station_handoffs_handler_idx
  on public.milton_station_handoffs (handler_user_id, handed_at desc);

-- Forces the signed-in person onto the row. Runs before the RLS WITH CHECK,
-- so a typed handler id never lands. Service role (auth.uid() is null) may
-- name a real staff handler for maintenance; the name still comes from the
-- staff table, not from the statement.
create or replace function milton_station_private.milton_station_handoffs_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := (select auth.uid());
  actor_role text;
  actor_name text;
  actor_email text;
begin
  if tg_op = 'DELETE' then
    if actor is not null then
      raise exception 'Handoffs are voided, not deleted';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if actor is not null then
      new.handler_user_id := actor;
    end if;

    select role, display_name, email
      into actor_role, actor_name, actor_email
    from public.milton_station_admins
    where user_id = new.handler_user_id;

    if actor_role is null or actor_role not in ('owner', 'admin', 'helper') then
      raise exception 'The signed-in person is not Milton Station staff';
    end if;

    new.handler_name := left(coalesce(nullif(btrim(actor_name), ''), actor_email), 254);
    new.handler_email := left(lower(actor_email), 254);
    new.id_checked := coalesce(new.id_checked, false);
    new.customer_name := btrim(new.customer_name);
    new.tracking_hint := nullif(btrim(coalesce(new.tracking_hint, '')), '');
    new.notes := nullif(btrim(coalesce(new.notes, '')), '');
    new.voided_at := null;
    new.voided_by := null;
    new.voided_by_name := null;
    new.void_reason := null;
    new.created_at := now();
    new.updated_at := now();

    if actor is null then
      if new.handed_at is null then
        new.handed_at := now();
      end if;
    elsif actor_role <> 'owner' or new.handed_at is null then
      new.handed_at := now();
    end if;

    if new.handed_at > now() + interval '5 minutes' then
      raise exception 'Handoff time cannot be in the future';
    end if;
    if new.handed_at < timestamptz '2024-01-01 00:00:00+00' then
      raise exception 'Handoff time is too far in the past';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if actor is null then
      return new;
    end if;

    select role, display_name, email
      into actor_role, actor_name, actor_email
    from public.milton_station_admins
    where user_id = actor;

    if actor_role is distinct from 'owner' then
      raise exception 'Only an owner can change a handoff';
    end if;
    if old.voided_at is not null then
      raise exception 'A voided handoff cannot be changed';
    end if;
    if new.id is distinct from old.id
      or new.handler_user_id is distinct from old.handler_user_id
      or new.handler_name is distinct from old.handler_name
      or new.handler_email is distinct from old.handler_email
      or new.created_at is distinct from old.created_at
    then
      raise exception 'Who handed off the package cannot be changed';
    end if;

    new.customer_name := btrim(new.customer_name);
    new.tracking_hint := nullif(btrim(coalesce(new.tracking_hint, '')), '');
    new.notes := nullif(btrim(coalesce(new.notes, '')), '');
    new.id_checked := coalesce(new.id_checked, false);
    new.updated_at := now();

    if new.void_reason is not null or new.voided_at is not null or new.voided_by is not null then
      if new.void_reason is null or char_length(btrim(new.void_reason)) < 1 then
        raise exception 'A void needs a reason';
      end if;
      new.void_reason := btrim(new.void_reason);
      new.voided_at := now();
      new.voided_by := actor;
      new.voided_by_name := coalesce(nullif(btrim(actor_name), ''), actor_email);
    else
      new.voided_at := null;
      new.voided_by := null;
      new.voided_by_name := null;
      new.void_reason := null;
    end if;

    if new.handed_at is null then
      raise exception 'Handoff time is required';
    end if;
    if new.handed_at > now() + interval '5 minutes' then
      raise exception 'Handoff time cannot be in the future';
    end if;
    if new.handed_at < timestamptz '2024-01-01 00:00:00+00' then
      raise exception 'Handoff time is too far in the past';
    end if;
    return new;
  end if;

  return null;
end;
$$;

revoke all on function milton_station_private.milton_station_handoffs_guard() from public, anon;
grant execute on function milton_station_private.milton_station_handoffs_guard() to authenticated, service_role;

drop trigger if exists milton_station_handoffs_guard on public.milton_station_handoffs;
create trigger milton_station_handoffs_guard
  before insert or update or delete on public.milton_station_handoffs
  for each row execute function milton_station_private.milton_station_handoffs_guard();

alter table public.milton_station_handoffs enable row level security;

drop policy if exists milton_station_handoffs_select on public.milton_station_handoffs;
create policy milton_station_handoffs_select
  on public.milton_station_handoffs
  for select
  to authenticated
  using (
    (select milton_station_private.milton_station_is_admin())
    or handler_user_id = (select auth.uid())
  );

drop policy if exists milton_station_handoffs_insert on public.milton_station_handoffs;
create policy milton_station_handoffs_insert
  on public.milton_station_handoffs
  for insert
  to authenticated
  with check (
    (select milton_station_private.milton_station_is_staff())
    and handler_user_id = (select auth.uid())
    and voided_at is null
    and voided_by is null
    and void_reason is null
  );

-- Owners correct a live row or void it. The trigger rejects everyone else,
-- rejects handler changes, and rejects edits after a void.
drop policy if exists milton_station_handoffs_update on public.milton_station_handoffs;
create policy milton_station_handoffs_update
  on public.milton_station_handoffs
  for update
  to authenticated
  using (
    (select milton_station_private.milton_station_is_owner())
    and voided_at is null
  )
  with check (
    (select milton_station_private.milton_station_is_owner())
  );

-- No DELETE policy. Authenticated also has no delete grant.

revoke all on table public.milton_station_handoffs from public, anon;
grant select, insert on table public.milton_station_handoffs to authenticated;
-- Handler identity and who voided the row are not updatable by the browser role.
-- The trigger fills voided_by / voided_by_name while the statement is still running.
grant update (
  customer_name,
  package_count,
  tracking_hint,
  notes,
  id_checked,
  handed_at,
  voided_at,
  void_reason
) on table public.milton_station_handoffs to authenticated;
grant select, insert, update, delete on table public.milton_station_handoffs to service_role;

comment on table public.milton_station_handoffs is
  'Packages handed to a customer. handler_user_id is the signed-in staff member. Voided rows stay and are left out of counts.';

comment on column public.milton_station_handoffs.handler_user_id is
  'Set from auth.uid() by milton_station_handoffs_guard. Not client-supplied.';

comment on column public.milton_station_handoffs.handed_at is
  'Defaults to now(). A non-owner insert is forced to now(). Only an owner can keep or later change a different time.';
