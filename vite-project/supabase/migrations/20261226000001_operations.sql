-- Clinic operations: wellness packages, boarding board, admitted-patient
-- medicine board. (The restock list is built from inventory in the app.)

-- =====================================================================
-- Wellness packages: prepaid bundles; CN counts what's used
-- =====================================================================
create table if not exists public.package_types (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references public.clinics (id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 80),
  description text check (description is null or length(description) <= 300),
  price       numeric(12, 2) not null check (price >= 0),
  uses        int not null check (uses between 1 and 50),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
alter table public.package_types enable row level security;
create policy "package_types: staff read" on public.package_types for select to authenticated using (public.is_clinic_member(clinic_id));
create policy "package_types: managers write" on public.package_types for all to authenticated
  using (public.has_clinic_role(clinic_id, array['owner', 'admin']::public.clinic_role[]))
  with check (public.has_clinic_role(clinic_id, array['owner', 'admin']::public.clinic_role[]));
revoke all on public.package_types from anon, authenticated;
grant select, insert, update on public.package_types to authenticated;

create table if not exists public.pet_packages (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null references public.clinics (id) on delete cascade,
  pet_id       uuid not null,
  name         text not null,
  description  text,
  price        numeric(12, 2) not null,
  uses         int not null check (uses > 0),
  used         int not null default 0 check (used >= 0 and used <= uses),
  sold_on      date not null,
  sold_by      uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  foreign key (pet_id, clinic_id) references public.pets (id, clinic_id) on delete cascade
);
create table if not exists public.package_uses (
  id          uuid primary key default gen_random_uuid(),
  package_id  uuid not null references public.pet_packages (id) on delete cascade,
  used_on     date not null,
  note        text check (note is null or length(note) <= 200),
  used_by     uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
alter table public.pet_packages enable row level security;
alter table public.package_uses enable row level security;
create policy "pet_packages: staff read" on public.pet_packages for select to authenticated using (public.is_clinic_member(clinic_id));
create policy "pet_packages: owner reads own" on public.pet_packages for select to authenticated
  using (exists (select 1 from public.pets p where p.id = pet_id and public.is_my_customer_record(p.customer_id)));
create policy "package_uses: read" on public.package_uses for select to authenticated
  using (exists (select 1 from public.pet_packages k join public.pets p on p.id = k.pet_id where k.id = package_id
                 and (public.is_clinic_member(k.clinic_id) or public.is_my_customer_record(p.customer_id))));
revoke all on public.pet_packages, public.package_uses from anon, authenticated;
grant select on public.pet_packages, public.package_uses to authenticated;

create or replace function public.sell_package(p_pet_id uuid, p_type_id uuid)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare v_pet public.pets; t public.package_types; v_id uuid;
begin
  select * into v_pet from public.pets where id = p_pet_id;
  select * into t from public.package_types where id = p_type_id;
  if v_pet.id is null or t.id is null or t.clinic_id <> v_pet.clinic_id or not public.can_manage_bookings(v_pet.clinic_id) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if not t.is_active then raise exception 'This package is no longer offered.'; end if;
  insert into public.pet_packages (clinic_id, pet_id, name, description, price, uses, sold_on)
  values (v_pet.clinic_id, v_pet.id, t.name, t.description, t.price, t.uses, public.clinic_local_date(v_pet.clinic_id))
  returning id into v_id;
  perform public.log_event(v_pet.clinic_id, 'package.sold', 'pet_packages', v_id::text);
  return v_id;
end;
$$;

create or replace function public.use_package(p_package_id uuid, p_note text default null)
returns int
language plpgsql security definer
set search_path = ''
as $$
declare k public.pet_packages;
begin
  select * into k from public.pet_packages where id = p_package_id for update;
  if k.id is null or not public.is_clinic_member(k.clinic_id) or public.has_clinic_role(k.clinic_id, array['assistant']::public.clinic_role[]) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if k.used >= k.uses then raise exception 'All visits in this package are used.'; end if;
  update public.pet_packages set used = used + 1 where id = k.id;
  insert into public.package_uses (package_id, used_on, note) values (k.id, public.clinic_local_date(k.clinic_id), nullif(trim(coalesce(p_note, '')), ''));
  return k.uses - k.used - 1;
end;
$$;

-- =====================================================================
-- Boarding board: kennels, stays and daily care ticks (no photos)
-- =====================================================================
create table if not exists public.boarding_stays (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references public.clinics (id) on delete cascade,
  pet_id      uuid not null,
  kennel      text not null check (length(trim(kennel)) between 1 and 20),
  kind        text not null default 'boarding' check (kind in ('boarding', 'grooming')),
  check_in    date not null,
  check_out   date not null check (check_out >= check_in),
  notes       text check (notes is null or length(notes) <= 300),
  status      text not null default 'in' check (status in ('in', 'out')),
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  foreign key (pet_id, clinic_id) references public.pets (id, clinic_id) on delete cascade
);
create table if not exists public.boarding_checks (
  stay_id  uuid not null references public.boarding_stays (id) on delete cascade,
  day      date not null,
  kind     text not null check (kind in ('fed', 'walk', 'meds')),
  done_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  done_at  timestamptz not null default now(),
  primary key (stay_id, day, kind)
);
alter table public.boarding_stays enable row level security;
alter table public.boarding_checks enable row level security;
create policy "boarding_stays: staff" on public.boarding_stays for all to authenticated
  using (public.is_clinic_member(clinic_id)) with check (public.is_clinic_member(clinic_id));
create policy "boarding_stays: owner reads own" on public.boarding_stays for select to authenticated
  using (exists (select 1 from public.pets p where p.id = pet_id and public.is_my_customer_record(p.customer_id)));
create policy "boarding_checks: staff" on public.boarding_checks for all to authenticated
  using (exists (select 1 from public.boarding_stays s where s.id = stay_id and public.is_clinic_member(s.clinic_id)))
  with check (exists (select 1 from public.boarding_stays s where s.id = stay_id and public.is_clinic_member(s.clinic_id)));
revoke all on public.boarding_stays, public.boarding_checks from anon, authenticated;
grant select on public.boarding_stays, public.boarding_checks to authenticated;
grant insert (clinic_id, pet_id, kennel, kind, check_in, check_out, notes) on public.boarding_stays to authenticated;
grant update (kennel, check_in, check_out, notes, status) on public.boarding_stays to authenticated;
grant insert (stay_id, day, kind), delete on public.boarding_checks to authenticated;

-- =====================================================================
-- Admitted patients: medicine times ticked by nurses, shift to shift
-- =====================================================================
create table if not exists public.admissions (
  id             uuid primary key default gen_random_uuid(),
  clinic_id      uuid not null references public.clinics (id) on delete cascade,
  pet_id         uuid not null,
  reason         text not null check (length(trim(reason)) between 1 and 120),
  admitted_at    timestamptz not null default now(),
  discharged_at  timestamptz,
  created_by     uuid references public.profiles (id) on delete set null default auth.uid(),
  foreign key (pet_id, clinic_id) references public.pets (id, clinic_id) on delete cascade
);
create table if not exists public.admission_meds (
  id            uuid primary key default gen_random_uuid(),
  admission_id  uuid not null references public.admissions (id) on delete cascade,
  name          text not null check (length(trim(name)) between 1 and 80),
  dose          text check (dose is null or length(dose) <= 60),
  times         time[] not null check (cardinality(times) between 1 and 12),
  is_active     boolean not null default true
);
create table if not exists public.admission_doses (
  med_id     uuid not null references public.admission_meds (id) on delete cascade,
  dose_date  date not null,
  dose_time  time not null,
  given_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  given_at   timestamptz not null default now(),
  primary key (med_id, dose_date, dose_time)
);
alter table public.admissions enable row level security;
alter table public.admission_meds enable row level security;
alter table public.admission_doses enable row level security;
create policy "admissions: staff" on public.admissions for all to authenticated
  using (public.is_clinic_member(clinic_id)) with check (public.is_clinic_member(clinic_id));
create policy "admission_meds: staff" on public.admission_meds for all to authenticated
  using (exists (select 1 from public.admissions a where a.id = admission_id and public.is_clinic_member(a.clinic_id)))
  with check (exists (select 1 from public.admissions a where a.id = admission_id and public.is_clinic_member(a.clinic_id)));
create policy "admission_doses: staff" on public.admission_doses for all to authenticated
  using (exists (select 1 from public.admission_meds m join public.admissions a on a.id = m.admission_id where m.id = med_id and public.is_clinic_member(a.clinic_id)))
  with check (exists (select 1 from public.admission_meds m join public.admissions a on a.id = m.admission_id where m.id = med_id and public.is_clinic_member(a.clinic_id)));
revoke all on public.admissions, public.admission_meds, public.admission_doses from anon, authenticated;
grant select on public.admissions, public.admission_meds, public.admission_doses to authenticated;
grant insert (clinic_id, pet_id, reason), update (reason, discharged_at) on public.admissions to authenticated;
grant insert (admission_id, name, dose, times), update (name, dose, times, is_active) on public.admission_meds to authenticated;
grant insert (med_id, dose_date, dose_time), delete on public.admission_doses to authenticated;

revoke all on function public.sell_package(uuid, uuid) from public, anon;
revoke all on function public.use_package(uuid, text) from public, anon;
grant execute on function public.sell_package(uuid, uuid) to authenticated;
grant execute on function public.use_package(uuid, text) to authenticated;
