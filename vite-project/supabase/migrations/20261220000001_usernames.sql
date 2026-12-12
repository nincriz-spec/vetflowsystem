-- Staff log in with a username instead of an email.
-- Behind the scenes each username login uses the address <username>@login.invalid
-- (a reserved domain that never receives mail). The person's real email, if given,
-- is kept on their profile for the clinic's records. Safe to run more than once.

alter table public.profiles add column if not exists username text;

do $$ begin
  alter table public.profiles add constraint profiles_username_format
    check (username is null or username ~ '^[a-z0-9][a-z0-9._-]{2,29}$');
exception when duplicate_object then null; end $$;

create unique index if not exists profiles_username_key on public.profiles (username);

create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_username text := nullif(lower(trim(new.raw_user_meta_data ->> 'username')), '');
  v_contact  text := nullif(trim(new.raw_user_meta_data ->> 'contact_email'), '');
begin
  insert into public.profiles (id, full_name, email, phone, username)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120),
    coalesce(v_contact, case when new.email like '%@login.invalid' then null else new.email end),
    left(new.raw_user_meta_data ->> 'phone', 40),
    v_username
  );
  return new;
end;
$$;

-- Usernames are half of a login, so pet owners (who can see their vets' names)
-- must not see them. Only the person themself and their clinic managers can.
revoke select on public.profiles from authenticated, anon;
grant select (id, full_name, email, phone, created_at, updated_at) on public.profiles to authenticated;

create or replace function public.my_username()
returns text
language sql stable security definer
set search_path = ''
as $$ select username from public.profiles where id = auth.uid(); $$;

create or replace function public.staff_usernames(p_clinic_id uuid)
returns table (user_id uuid, username text)
language sql stable security definer
set search_path = ''
as $$
  select m.user_id, p.username
  from public.clinic_members m join public.profiles p on p.id = m.user_id
  where m.clinic_id = p_clinic_id
    and public.has_clinic_role(p_clinic_id, array['owner', 'admin']::public.clinic_role[]);
$$;

revoke all on function public.my_username() from public, anon;
revoke all on function public.staff_usernames(uuid) from public, anon;
grant execute on function public.my_username() to authenticated;
grant execute on function public.staff_usernames(uuid) to authenticated;
