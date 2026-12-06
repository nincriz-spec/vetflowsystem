-- =====================================================================
-- VETFLOW · Pet health: conditions, medicines and medicine reminders
--
-- Vets (and clinic owners/admins) record a pet's conditions and the
-- medicines prescribed, with the times of day each dose is due.
-- Pet owners see them in their account on the clinic website, get a "Today's medicines" list,
-- and tick doses off. Email and SMS reminders come later.
--
-- Run once, after 20261207000001_owners_pets_bookings.sql.
-- =====================================================================

create type public.condition_status as enum ('active', 'chronic', 'resolved');

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------

-- A diagnosis or health issue: "Skin allergy", "Chronic kidney disease".
create table public.pet_conditions (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null,
  pet_id        uuid not null,
  name          text not null check (length(trim(name)) between 1 and 120),
  status        public.condition_status not null default 'active',
  diagnosed_on  date,
  notes         text check (notes is null or length(notes) <= 1000),
  recorded_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  foreign key (pet_id, clinic_id) references public.pets (id, clinic_id) on delete cascade
);
create index pet_conditions_pet_idx on public.pet_conditions (pet_id);

-- A medicine course. dose_times are the times of day a dose is due
-- (empty = "as needed", no reminders). end_date null = ongoing.
create table public.pet_medications (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null,
  pet_id         uuid not null,
  condition_id   uuid references public.pet_conditions (id) on delete set null,
  name           text not null check (length(trim(name)) between 1 and 120),
  dose           text not null check (length(trim(dose)) between 1 and 80),
  instructions   text check (instructions is null or length(instructions) <= 300),
  dose_times     time[] not null default '{}' check (cardinality(dose_times) <= 6),
  start_date     date not null,
  end_date       date check (end_date is null or end_date >= start_date),
  is_active      boolean not null default true,
  notes          text check (notes is null or length(notes) <= 1000),
  prescribed_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  foreign key (pet_id, clinic_id) references public.pets (id, clinic_id) on delete cascade
);
create index pet_medications_pet_idx on public.pet_medications (pet_id);

-- One row per dose ticked off as given.
create table public.medication_doses (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null references public.clinics (id) on delete cascade,
  pet_id         uuid not null,
  medication_id  uuid not null references public.pet_medications (id) on delete cascade,
  dose_date      date not null,
  dose_time      time not null,
  given_at       timestamptz not null default now(),
  given_by       uuid references public.profiles (id) on delete set null,
  unique (medication_id, dose_date, dose_time)
);
create index medication_doses_pet_idx on public.medication_doses (pet_id, dose_date);

create trigger pet_conditions_updated_at  before update on public.pet_conditions  for each row execute function public.set_updated_at();
create trigger pet_medications_updated_at before update on public.pet_medications for each row execute function public.set_updated_at();

-- A condition linked to a medicine must be for the same pet.
create function public.check_medication_condition()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if new.condition_id is not null
     and not exists (select 1 from public.pet_conditions where id = new.condition_id and pet_id = new.pet_id) then
    raise exception 'That condition belongs to another pet';
  end if;
  -- Keep the times tidy: sorted, no repeats.
  new.dose_times := array(select distinct t from unnest(new.dose_times) t order by t);
  return new;
end;
$$;
create trigger pet_medications_check before insert or update on public.pet_medications
  for each row execute function public.check_medication_condition();

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------

-- Vets, clinic owners and admins record health information.
create function public.can_record_health(p_clinic_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.has_clinic_role(p_clinic_id, array['owner', 'admin', 'veterinarian']::public.clinic_role[]);
$$;

-- The signed-in pet owner's own pet (at an open clinic).
create function public.is_my_pet(p_pet_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.pets p
    where p.id = p_pet_id and public.is_my_customer_record(p.customer_id)
  );
$$;

-- Tell the owner when a new medicine is prescribed.
create function public.notify_new_medication()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_pet  public.pets;
  v_when text;
begin
  select * into v_pet from public.pets where id = new.pet_id;
  v_when := case when cardinality(new.dose_times) = 0 then 'as needed'
                 else (select string_agg(to_char(t, 'FMHH12:MI AM'), ', ') from unnest(new.dose_times) t) end;
  perform public.notify_customer(
    v_pet.customer_id,
    'New medicine for ' || v_pet.name || ': ' || new.name,
    new.dose || ', ' || v_when || coalesce('. ' || new.instructions, '') || '.',
    '/account/pets/' || v_pet.id
  );
  perform public.log_event(new.clinic_id, 'medication.prescribed', 'pet_medication', new.id::text,
                           jsonb_build_object('pet_id', new.pet_id, 'name', new.name));
  return new;
end;
$$;
create trigger pet_medications_notify after insert on public.pet_medications
  for each row execute function public.notify_new_medication();

-- ---------------------------------------------------------------------
-- Mark a dose as given (or undo). Pet owners for their own pets, and
-- any staff of the clinic. Only real dose slots, within the last 7 days.
-- ---------------------------------------------------------------------
create function public.mark_dose(p_medication_id uuid, p_date date, p_time time, p_given boolean default true)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  m       public.pet_medications;
  v_today date;
begin
  select * into m from public.pet_medications where id = p_medication_id;
  if m.id is null or not (public.is_my_pet(m.pet_id) or public.is_clinic_member(m.clinic_id)) then
    raise exception 'Medicine not found' using errcode = '42501';
  end if;
  v_today := public.clinic_now_date(m.clinic_id);
  if not (p_time = any (m.dose_times)) then raise exception 'That is not one of this medicine''s dose times'; end if;
  if p_date > v_today or p_date < v_today - 7 then raise exception 'You can only tick off doses from the last 7 days'; end if;
  if p_date < m.start_date or (m.end_date is not null and p_date > m.end_date) then
    raise exception 'That day is outside this medicine''s course';
  end if;

  if p_given then
    if not m.is_active then raise exception 'This medicine has been stopped'; end if;
    insert into public.medication_doses (clinic_id, pet_id, medication_id, dose_date, dose_time, given_by)
    values (m.clinic_id, m.pet_id, m.id, p_date, p_time, auth.uid())
    on conflict (medication_id, dose_date, dose_time) do nothing;
  else
    delete from public.medication_doses where medication_id = m.id and dose_date = p_date and dose_time = p_time;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.pet_conditions   enable row level security;
alter table public.pet_medications  enable row level security;
alter table public.medication_doses enable row level security;

create policy "pet_conditions: read" on public.pet_conditions
  for select to authenticated using (public.is_clinic_member(clinic_id) or public.is_my_pet(pet_id));
create policy "pet_conditions: vets add" on public.pet_conditions
  for insert to authenticated with check (public.can_record_health(clinic_id));
create policy "pet_conditions: vets edit" on public.pet_conditions
  for update to authenticated using (public.can_record_health(clinic_id)) with check (public.can_record_health(clinic_id));
create policy "pet_conditions: vets delete" on public.pet_conditions
  for delete to authenticated using (public.can_record_health(clinic_id));

create policy "pet_medications: read" on public.pet_medications
  for select to authenticated using (public.is_clinic_member(clinic_id) or public.is_my_pet(pet_id));
create policy "pet_medications: vets add" on public.pet_medications
  for insert to authenticated with check (public.can_record_health(clinic_id));
create policy "pet_medications: vets edit" on public.pet_medications
  for update to authenticated using (public.can_record_health(clinic_id)) with check (public.can_record_health(clinic_id));
create policy "pet_medications: vets delete" on public.pet_medications
  for delete to authenticated using (public.can_record_health(clinic_id));

create policy "medication_doses: read" on public.medication_doses
  for select to authenticated using (public.is_clinic_member(clinic_id) or public.is_my_pet(pet_id));

-- Pet owners can see the name of the vet who prescribed their pet's medicine.
create policy "profiles: clients see prescribers" on public.profiles
  for select to authenticated using (
    exists (select 1 from public.pet_medications m
            where m.prescribed_by = profiles.id and public.is_my_pet(m.pet_id))
  );

-- ---------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------
revoke all on public.pet_conditions, public.pet_medications, public.medication_doses from anon, authenticated;
grant select on public.pet_conditions, public.pet_medications, public.medication_doses to authenticated;

grant insert (clinic_id, pet_id, name, status, diagnosed_on, notes) on public.pet_conditions to authenticated;
grant update (name, status, diagnosed_on, notes) on public.pet_conditions to authenticated;
grant delete on public.pet_conditions to authenticated;

grant insert (clinic_id, pet_id, condition_id, name, dose, instructions, dose_times, start_date, end_date, notes)
  on public.pet_medications to authenticated;
grant update (condition_id, name, dose, instructions, dose_times, start_date, end_date, is_active, notes)
  on public.pet_medications to authenticated;
grant delete on public.pet_medications to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.can_record_health(uuid),
  public.is_my_pet(uuid),
  public.mark_dose(uuid, date, time, boolean)
  to authenticated;
-- Earlier public functions stay available to visitors.
grant execute on function public.public_clinic(text) to anon, authenticated;
grant execute on function public.submit_booking_request(text, text, text, text, text, text, text, text, date, time, text, boolean)
  to anon, authenticated;
