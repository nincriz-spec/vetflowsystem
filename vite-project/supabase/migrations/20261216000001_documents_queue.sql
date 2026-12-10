-- =====================================================================
-- 1. Vet license numbers (printed on certificates and prescriptions)
-- 2. Walk-in queue: today's numbered line for the front desk and vets
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. License numbers
-- ---------------------------------------------------------------------
alter table public.clinic_members
  add column if not exists license_no text check (license_no is null or length(license_no) <= 40);

-- A vet sets their own number; owners and admins can set anyone's
-- (admins: not other owners or admins), same rule as changing roles.
create or replace function public.set_member_license(p_member_id uuid, p_license_no text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  m public.clinic_members;
begin
  select * into m from public.clinic_members where id = p_member_id;
  if m.id is null then raise exception 'Staff member not found'; end if;
  if not (
    m.user_id = auth.uid()
    or public.has_clinic_role(m.clinic_id, array['owner']::public.clinic_role[])
    or (public.has_clinic_role(m.clinic_id, array['admin']::public.clinic_role[]) and m.role not in ('owner', 'admin'))
  ) then
    raise exception 'You are not allowed to change this license number' using errcode = '42501';
  end if;
  update public.clinic_members set license_no = nullif(trim(p_license_no), ''), updated_at = now() where id = m.id;
  perform public.log_event(m.clinic_id, 'member.license', 'clinic_member', m.id::text);
end;
$$;

-- ---------------------------------------------------------------------
-- 2. Walk-in queue
-- ---------------------------------------------------------------------
do $$ begin
  create type public.queue_status as enum ('waiting', 'serving', 'done', 'left');
exception when duplicate_object then null; end $$;

create table if not exists public.clinic_queue (
  id              uuid primary key default gen_random_uuid(),
  clinic_id       uuid not null references public.clinics (id) on delete cascade,
  queue_date      date not null,
  number          int  not null check (number > 0),
  customer_id     uuid,
  pet_id          uuid,
  appointment_id  uuid references public.appointments (id) on delete set null,
  owner_name      text not null check (length(trim(owner_name)) between 1 and 120),
  pet_name        text check (pet_name is null or length(pet_name) <= 80),
  phone           text check (phone is null or length(phone) <= 40),
  reason          text check (reason is null or length(reason) <= 120),
  vet_id          uuid references public.profiles (id) on delete set null,
  status          public.queue_status not null default 'waiting',
  created_by      uuid references auth.users (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now(),
  called_at       timestamptz,
  done_at         timestamptz,
  unique (clinic_id, queue_date, number),
  foreign key (customer_id, clinic_id) references public.customers (id, clinic_id) on delete set null (customer_id),
  foreign key (pet_id, clinic_id) references public.pets (id, clinic_id) on delete set null (pet_id)
);
create index if not exists clinic_queue_day_idx on public.clinic_queue (clinic_id, queue_date, status);
create unique index if not exists clinic_queue_appointment_once on public.clinic_queue (appointment_id) where appointment_id is not null;

alter table public.clinic_queue enable row level security;
drop policy if exists "clinic_queue: staff read" on public.clinic_queue;
create policy "clinic_queue: staff read" on public.clinic_queue
  for select to authenticated using (public.is_clinic_member(clinic_id));
revoke all on public.clinic_queue from anon, authenticated;
grant select on public.clinic_queue to authenticated;

-- The clinic's own date today.
create or replace function public.clinic_local_date(p_clinic_id uuid)
returns date
language sql stable security definer
set search_path = ''
as $$
  select (now() at time zone coalesce((select timezone from public.clinics where id = p_clinic_id), 'Asia/Manila'))::date;
$$;

-- Add someone to today's line. Either a client on file (customer, pet), a
-- confirmed appointment checking in, or just a name for a new walk-in.
create or replace function public.queue_add(
  p_clinic_id uuid,
  p_owner_name text default null, p_pet_name text default null, p_phone text default null,
  p_reason text default null, p_customer_id uuid default null, p_pet_id uuid default null,
  p_vet_id uuid default null, p_appointment_id uuid default null)
returns table (id uuid, number int)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_day   date := public.clinic_local_date(p_clinic_id);
  v_num   int;
  v_owner text := nullif(trim(p_owner_name), '');
  v_pet   text := nullif(trim(p_pet_name), '');
  v_phone text := nullif(trim(p_phone), '');
  v_reason text := nullif(trim(p_reason), '');
  v_cust  uuid := p_customer_id;
  v_petid uuid := p_pet_id;
  v_vet   uuid := p_vet_id;
  a public.appointments;
  v_id uuid;
begin
  perform public.require_booking_staff(p_clinic_id);

  if p_appointment_id is not null then
    select * into a from public.appointments where appointments.id = p_appointment_id;
    if a.id is null or a.clinic_id <> p_clinic_id then raise exception 'Appointment not found'; end if;
    if a.status <> 'confirmed' then raise exception 'Only confirmed appointments can check in'; end if;
    if exists (select 1 from public.clinic_queue q where q.appointment_id = a.id) then
      raise exception 'This appointment is already in the queue';
    end if;
    v_cust := a.customer_id; v_petid := a.pet_id; v_vet := coalesce(v_vet, a.vet_id);
    select t.name into v_reason from public.appointment_types t where t.id = a.appointment_type_id;
  end if;

  if v_petid is not null then
    select p.customer_id, p.name into v_cust, v_pet from public.pets p where p.id = v_petid and p.clinic_id = p_clinic_id;
    if v_cust is null then raise exception 'Pet not found'; end if;
  end if;
  if v_cust is not null then
    select c.full_name, coalesce(v_phone, c.phone) into v_owner, v_phone
    from public.customers c where c.id = v_cust and c.clinic_id = p_clinic_id;
    if v_owner is null then raise exception 'Client not found'; end if;
  end if;
  if v_owner is null then raise exception 'Enter the client’s name'; end if;
  if v_vet is not null and not exists (
    select 1 from public.clinic_members m where m.clinic_id = p_clinic_id and m.user_id = v_vet and m.is_active
  ) then raise exception 'That vet is not on this clinic’s staff'; end if;

  -- One number at a time per clinic and day.
  perform pg_advisory_xact_lock(hashtext('vetflow-queue:' || p_clinic_id::text || ':' || v_day::text));
  select coalesce(max(q.number), 0) + 1 into v_num from public.clinic_queue q where q.clinic_id = p_clinic_id and q.queue_date = v_day;

  insert into public.clinic_queue (clinic_id, queue_date, number, customer_id, pet_id, appointment_id,
                                   owner_name, pet_name, phone, reason, vet_id)
  values (p_clinic_id, v_day, v_num, v_cust, v_petid, p_appointment_id,
          left(v_owner, 120), left(v_pet, 80), left(v_phone, 40), left(v_reason, 120), v_vet)
  returning clinic_queue.id into v_id;

  perform public.log_event(p_clinic_id, 'queue.added', 'clinic_queue', v_id::text);
  return query select v_id, v_num;
end;
$$;

-- Move someone along the line: serving (with a vet), done, or left without being seen.
create or replace function public.queue_set_status(p_id uuid, p_status public.queue_status, p_vet_id uuid default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  q public.clinic_queue;
begin
  select * into q from public.clinic_queue where id = p_id for update;
  if q.id is null then raise exception 'Queue entry not found'; end if;
  perform public.require_booking_staff(q.clinic_id);
  if q.status in ('done', 'left') and p_status <> 'waiting' then raise exception 'This visit is already closed'; end if;
  if p_vet_id is not null and not exists (
    select 1 from public.clinic_members m where m.clinic_id = q.clinic_id and m.user_id = p_vet_id and m.is_active
  ) then raise exception 'That vet is not on this clinic’s staff'; end if;

  update public.clinic_queue
     set status = p_status,
         vet_id = coalesce(p_vet_id, vet_id),
         called_at = case when p_status = 'serving' then now() when p_status = 'waiting' then null else called_at end,
         done_at = case when p_status in ('done', 'left') then now() else null end
   where id = q.id;

  -- A checked-in appointment that is seen counts as completed.
  if p_status = 'done' and q.appointment_id is not null
     and exists (select 1 from public.appointments a where a.id = q.appointment_id and a.status = 'confirmed') then
    update public.appointments set status = 'completed' where id = q.appointment_id;
  end if;
  perform public.log_event(q.clinic_id, 'queue.' || p_status::text, 'clinic_queue', q.id::text);
end;
$$;

-- "Call next": the lowest waiting number today goes to this vet.
create or replace function public.queue_call_next(p_clinic_id uuid, p_vet_id uuid default null)
returns table (id uuid, number int)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid; v_num int;
begin
  perform public.require_booking_staff(p_clinic_id);
  select q.id, q.number into v_id, v_num
  from public.clinic_queue q
  where q.clinic_id = p_clinic_id and q.queue_date = public.clinic_local_date(p_clinic_id) and q.status = 'waiting'
    and (q.vet_id is null or p_vet_id is null or q.vet_id = p_vet_id)
  order by q.number
  limit 1
  for update skip locked;
  if v_id is null then return; end if;
  perform public.queue_set_status(v_id, 'serving', p_vet_id);
  return query select v_id, v_num;
end;
$$;

revoke all on function public.set_member_license(uuid, text) from public, anon;
revoke all on function public.clinic_local_date(uuid) from public, anon;
revoke all on function public.queue_add(uuid, text, text, text, text, uuid, uuid, uuid, uuid) from public, anon;
revoke all on function public.queue_set_status(uuid, public.queue_status, uuid) from public, anon;
revoke all on function public.queue_call_next(uuid, uuid) from public, anon;
grant execute on function public.set_member_license(uuid, text) to authenticated;
grant execute on function public.clinic_local_date(uuid) to authenticated;
grant execute on function public.queue_add(uuid, text, text, text, text, uuid, uuid, uuid, uuid) to authenticated;
grant execute on function public.queue_set_status(uuid, public.queue_status, uuid) to authenticated;
grant execute on function public.queue_call_next(uuid, uuid) to authenticated;
