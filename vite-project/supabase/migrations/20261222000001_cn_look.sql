-- CN new look: temperament stickers on pets, staff pet avatars, and a
-- clinic switch for the roaming animal animations.

-- How a pet behaves at the clinic, shown as a sticker to staff.
alter table public.pets
  add column if not exists temperament text
  check (temperament is null or temperament in ('calm', 'nervous', 'bites', 'shy'));

grant insert (temperament) on public.pets to authenticated;
grant update (temperament) on public.pets to authenticated;

-- Only clinic staff may set or change it; the website never shows it to owners.
create or replace function public.pets_guard_temperament()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.temperament is not null and not public.is_clinic_member(new.clinic_id) then
      new.temperament := null;
    end if;
  elsif new.temperament is distinct from old.temperament and not public.is_clinic_member(new.clinic_id) then
    raise exception 'Only clinic staff can set a pet''s temperament.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists pets_guard_temperament on public.pets;
create trigger pets_guard_temperament
  before insert or update on public.pets
  for each row execute function public.pets_guard_temperament();

-- Each staff member picks a cartoon animal for their profile picture.
alter table public.profiles
  add column if not exists avatar text
  check (avatar is null or avatar in ('fox', 'panda', 'rabbit', 'owl', 'cat', 'dog', 'bear', 'koala', 'tiger', 'penguin', 'frog', 'hamster'));

grant select (avatar) on public.profiles to authenticated;
grant update (avatar) on public.profiles to authenticated;

-- Roaming bird and bunny in CN: on by default, the owner or admin can turn them off.
alter table public.clinics
  add column if not exists animations_on boolean not null default true;

grant update (animations_on) on public.clinics to authenticated;

-- Staff avatars for a clinic (name + avatar only), for visits and the staff list.
create or replace function public.staff_avatars(p_clinic_id uuid)
returns table (user_id uuid, avatar text)
language sql stable security definer
set search_path = ''
as $$
  select m.user_id, p.avatar
  from public.clinic_members m
  join public.profiles p on p.id = m.user_id
  where m.clinic_id = p_clinic_id and public.is_clinic_member(p_clinic_id);
$$;

revoke all on function public.staff_avatars(uuid) from public, anon;
grant execute on function public.staff_avatars(uuid) to authenticated;

-- Staff send a birthday greeting to a pet's owner (once a day per pet).
create or replace function public.send_birthday_greeting(p_pet_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_pet  public.pets;
  v_cust public.customers;
  v_age  int;
  v_title text;
begin
  select * into v_pet from public.pets where id = p_pet_id;
  if v_pet.id is null or not public.is_clinic_member(v_pet.clinic_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into v_cust from public.customers where id = v_pet.customer_id;
  if v_cust.user_id is null then
    raise exception 'This client has no account on your website yet. Greet them in person or by phone instead.';
  end if;
  v_age := case when v_pet.birth_date is null then null
                else extract(year from age(public.clinic_local_date(v_pet.clinic_id), v_pet.birth_date))::int end;
  v_title := 'Happy birthday, ' || v_pet.name || '! 🎂';
  if exists (select 1 from public.notifications n
             where n.user_id = v_cust.user_id and n.title = v_title
               and n.created_at > now() - interval '20 hours') then
    raise exception 'A birthday greeting was already sent today.';
  end if;
  perform public.notify_customer(v_cust.id, v_title,
    case when v_age > 0 then v_pet.name || ' turns ' || v_age || ' today. ' else '' end
      || 'Everyone at the clinic sends their love. 🐾', '/account/pets/' || v_pet.id);
  perform public.log_event(v_pet.clinic_id, 'pet.birthday_greeting', 'pets', v_pet.id::text);
end;
$$;

revoke all on function public.send_birthday_greeting(uuid) from public, anon;
grant execute on function public.send_birthday_greeting(uuid) to authenticated;
