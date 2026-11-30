-- Seed the first Milton Station owner.
-- This is NOT applied automatically. Run it once in the Supabase SQL editor
-- after the owner exists under Authentication → Users.
--
-- REPLACE THE PLACEHOLDER before you run it. The script refuses to run until you do.
-- Placeholder: REPLACE_WITH_OWNER_EMAIL
--
-- Example: change the line below to the owner's real address, such as
--   v_email text := 'ryan@miltonstation.com';
-- Do not commit a personal email unless you intend to.

do $$
declare
  v_email text := 'REPLACE_WITH_OWNER_EMAIL';
  v_id uuid;
begin
  if v_email is null or btrim(v_email) = '' or lower(v_email) = 'replace_with_owner_email' then
    raise exception
      'Set v_email to the owner''s Auth email before running supabase/snippets/milton_station_owner.sql';
  end if;

  select id into v_id
  from auth.users
  where lower(email) = lower(btrim(v_email));

  if v_id is null then
    raise exception
      'No Auth user for %. In the Supabase dashboard open Authentication → Users → Add user, create this email, then run this script again.',
      v_email;
  end if;

  insert into public.milton_station_admins (user_id, email, role, display_name, title)
  values (v_id, lower(btrim(v_email)), 'owner', 'Ryan Madsen', 'Owner')
  on conflict (user_id) do update
    set role = 'owner',
        email = excluded.email,
        display_name = case
          when public.milton_station_admins.display_name = '' then excluded.display_name
          else public.milton_station_admins.display_name
        end,
        title = case
          when public.milton_station_admins.title = '' then excluded.title
          else public.milton_station_admins.title
        end;

  raise notice 'Milton Station owner is % (%).', v_email, v_id;
end $$;
