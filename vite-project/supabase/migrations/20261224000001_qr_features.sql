-- QR features: scan-to-join the walk-in queue from the clinic door, and
-- lost-pet QR tags that show finders only what the owner chooses.

-- ---------------------------------------------------------------------
-- Clinic settings
-- ---------------------------------------------------------------------
alter table public.clinics
  add column if not exists website_url     text check (website_url is null or website_url ~ '^https://[^ ]+$'),
  add column if not exists queue_self_join boolean not null default false;
grant update (website_url, queue_self_join) on public.clinics to authenticated;

-- What anyone may know about an open clinic, now with its website address.
-- (public_clinic stays as it is; this is only for the door and tag pages.)

-- ---------------------------------------------------------------------
-- Scan-to-join
-- ---------------------------------------------------------------------
alter table public.clinic_queue
  add column if not exists self_token     uuid unique,
  add column if not exists self_joined_at timestamptz,
  add column if not exists arrived_at     timestamptz;

-- A pet owner at the door joins today's queue from their phone.
create or replace function public.queue_join_public(
  p_slug text, p_owner_name text, p_pet_name text default null, p_phone text default null, p_reason text default null)
returns table (token uuid, number int)
language plpgsql security definer
set search_path = ''
as $$
declare
  c public.clinics;
  v_day date; v_time time; v_num int; v_token uuid := gen_random_uuid();
begin
  select * into c from public.clinics where slug = p_slug and status in ('setup', 'active');
  if c.id is null or not c.queue_self_join then
    raise exception 'Joining the queue from your phone isn''t available at this clinic. Please see the front desk.';
  end if;
  v_day := (now() at time zone c.timezone)::date;
  v_time := (now() at time zone c.timezone)::time;
  if v_time < c.work_start or v_time > c.work_end then
    raise exception 'The clinic isn''t taking walk-ins right now. Opening hours are % to %.',
      to_char(c.work_start, 'FMHH12:MI AM'), to_char(c.work_end, 'FMHH12:MI AM');
  end if;
  if length(trim(coalesce(p_owner_name, ''))) not between 1 and 120 then raise exception 'Enter your name.'; end if;
  if p_pet_name is not null and length(p_pet_name) > 80 then raise exception 'The pet''s name is too long.'; end if;
  if p_phone is not null and length(p_phone) > 40 then raise exception 'The mobile number is too long.'; end if;
  if p_reason is not null and length(p_reason) > 120 then raise exception 'The reason is too long.'; end if;
  if (select count(*) from public.clinic_queue q where q.clinic_id = c.id and q.queue_date = v_day and q.self_token is not null) >= 80 then
    raise exception 'The online queue is full for today. Please see the front desk.';
  end if;

  perform 1 from public.clinics where id = c.id for update; -- one number at a time
  select coalesce(max(q.number), 0) + 1 into v_num from public.clinic_queue q where q.clinic_id = c.id and q.queue_date = v_day;
  insert into public.clinic_queue (clinic_id, queue_date, number, owner_name, pet_name, phone, reason, status, self_token, self_joined_at, created_by)
  values (c.id, v_day, v_num, trim(p_owner_name), nullif(trim(coalesce(p_pet_name, '')), ''), nullif(trim(coalesce(p_phone, '')), ''),
          nullif(trim(coalesce(p_reason, '')), ''), 'waiting', v_token, now(), null);
  return query select v_token, v_num;
end;
$$;

-- The owner's phone checks its ticket: their number, how many are ahead, and when they're called.
create or replace function public.queue_ticket(p_token uuid)
returns table (clinic_name text, number int, status public.queue_status, ahead int, vet_name text,
               arrived boolean, joined_at timestamptz, pet_name text)
language sql stable security definer
set search_path = ''
as $$
  select c.name, q.number, q.status,
         (select count(*)::int from public.clinic_queue w
           where w.clinic_id = q.clinic_id and w.queue_date = q.queue_date and w.status = 'waiting' and w.number < q.number),
         p.full_name, q.arrived_at is not null, q.self_joined_at, q.pet_name
  from public.clinic_queue q
  join public.clinics c on c.id = q.clinic_id
  left join public.profiles p on p.id = q.vet_id
  where q.self_token = p_token and q.self_token is not null;
$$;

-- Front desk confirms the person who joined by phone is really here.
create or replace function public.queue_mark_arrived(p_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare v_clinic uuid;
begin
  select clinic_id into v_clinic from public.clinic_queue where id = p_id;
  if v_clinic is null then raise exception 'Queue number not found'; end if;
  perform public.require_booking_staff(v_clinic);
  update public.clinic_queue set arrived_at = coalesce(arrived_at, now()) where id = p_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Lost-pet tags
-- ---------------------------------------------------------------------
alter table public.pets
  add column if not exists tag_code     text unique check (tag_code is null or tag_code ~ '^[A-Z0-9]{8}$'),
  add column if not exists finder_phone text check (finder_phone is null or length(finder_phone) <= 40),
  add column if not exists finder_note  text check (finder_note is null or length(finder_note) <= 120);
grant update (finder_phone, finder_note) on public.pets to authenticated;

-- Get (or make) the pet's tag code. Staff of the clinic or the pet's owner.
create or replace function public.pet_tag(p_pet_id uuid)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare v_pet public.pets; v_code text; v_try int := 0;
begin
  select * into v_pet from public.pets where id = p_pet_id;
  if v_pet.id is null or not (public.is_clinic_member(v_pet.clinic_id) or public.is_my_customer_record(v_pet.customer_id)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if v_pet.tag_code is not null then return v_pet.tag_code; end if;
  loop
    v_code := upper(substr(md5(gen_random_uuid()::text), 1, 8));
    begin
      update public.pets set tag_code = v_code where id = p_pet_id;
      return v_code;
    exception when unique_violation then
      v_try := v_try + 1;
      if v_try > 5 then raise; end if;
    end;
  end loop;
end;
$$;

-- What a finder sees after scanning the tag. No address, no owner name.
create or replace function public.found_pet(p_code text)
returns table (pet_name text, species public.pet_species, breed text, allergies text, note text,
               contact_phone text, contact_is_owner boolean, clinic_name text, clinic_phone text)
language sql stable security definer
set search_path = ''
as $$
  select p.name, p.species, p.breed, p.allergies, p.finder_note,
         coalesce(p.finder_phone, c.phone), p.finder_phone is not null, c.name, c.phone
  from public.pets p
  join public.clinics c on c.id = p.clinic_id
  where p.tag_code = upper(p_code) and p.is_active and c.status in ('setup', 'active');
$$;

-- ---------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------
revoke all on function public.queue_join_public(text, text, text, text, text) from public;
revoke all on function public.queue_ticket(uuid) from public;
revoke all on function public.queue_mark_arrived(uuid) from public, anon;
revoke all on function public.pet_tag(uuid) from public, anon;
revoke all on function public.found_pet(text) from public;
grant execute on function public.queue_join_public(text, text, text, text, text) to anon, authenticated;
grant execute on function public.queue_ticket(uuid) to anon, authenticated;
grant execute on function public.queue_mark_arrived(uuid) to authenticated;
grant execute on function public.pet_tag(uuid) to authenticated;
grant execute on function public.found_pet(text) to anon, authenticated;
