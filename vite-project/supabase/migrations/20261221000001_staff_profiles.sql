-- Owners and administrators can edit their staff's details (name, email for
-- records, mobile, username). Everyone can edit their own. Safe to run more than once.
-- A NULL argument means "keep as is"; an empty string clears email or mobile.

create or replace function public.update_staff_profile(
  p_clinic_id uuid, p_user_id uuid,
  p_full_name text default null, p_email text default null, p_phone text default null, p_username text default null
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_role  public.clinic_role;
  v_name  text := nullif(trim(p_full_name), '');
  v_email text := lower(trim(p_email));
  v_phone text := trim(p_phone);
  v_user  text := lower(trim(p_username));
begin
  select role into v_role from public.clinic_members where clinic_id = p_clinic_id and user_id = p_user_id;
  if v_role is null then raise exception 'That person isn''t on this clinic''s staff'; end if;

  if p_user_id <> auth.uid() and not (
       public.has_clinic_role(p_clinic_id, array['owner']::public.clinic_role[])
       or (public.has_clinic_role(p_clinic_id, array['admin']::public.clinic_role[]) and v_role not in ('owner', 'admin'))) then
    raise exception 'You can''t edit this person''s details' using errcode = '42501';
  end if;

  if p_full_name is not null and (v_name is null or length(v_name) > 120) then raise exception 'Enter a full name (up to 120 characters)'; end if;
  if v_email <> '' and (v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' or length(v_email) > 254 or v_email like '%@login.invalid') then
    raise exception 'Enter a valid email address, or leave it blank';
  end if;
  if length(v_phone) > 40 then raise exception 'Mobile number is too long'; end if;
  if p_username is not null and v_user !~ '^[a-z0-9][a-z0-9._-]{2,29}$' then
    raise exception 'Usernames are 3 to 30 characters: lowercase letters, numbers, dots, dashes or underscores';
  end if;
  if p_username is not null and exists (select 1 from public.profiles where username = v_user and id <> p_user_id) then
    raise exception 'The username "%" is taken. Try another.', v_user;
  end if;

  update public.profiles set
    full_name = coalesce(v_name, full_name),
    email     = case when p_email is null then email else nullif(v_email, '') end,
    phone     = case when p_phone is null then phone else nullif(v_phone, '') end,
    username  = case when p_username is null then username else v_user end
  where id = p_user_id;

  perform public.log_event(p_clinic_id, 'member.profile_updated', 'profile', p_user_id::text,
    jsonb_strip_nulls(jsonb_build_object('full_name', v_name, 'username', nullif(v_user, ''))));
end;
$$;

revoke all on function public.update_staff_profile(uuid, uuid, text, text, text, text) from public, anon;
grant execute on function public.update_staff_profile(uuid, uuid, text, text, text, text) to authenticated;
