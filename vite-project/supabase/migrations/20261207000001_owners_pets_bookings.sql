-- =====================================================================
-- VETFLOW · Owners, pets and bookings
--
-- Pet owners join a clinic from its branded portal, add their pets and
-- request appointments. The clinic's website sends booking requests too.
-- Staff confirm (with a time and a vet), decline, reschedule or complete.
-- A vet can never be double-booked.
-- =====================================================================

create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------------
-- Clinic branding for its pet owner portal
-- ---------------------------------------------------------------------
alter table public.clinics
  add column logo_url     text check (logo_url is null or logo_url ~ '^https://'),
  add column brand_color  text not null default '#A2532E' check (brand_color ~ '^#[0-9A-Fa-f]{6}$'),
  add column accent_color text not null default '#C9772F' check (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  add column booking_note text check (booking_note is null or length(booking_note) <= 500);

grant update (logo_url, brand_color, accent_color, booking_note) on public.clinics to authenticated;

-- What anyone may see about an open clinic before signing in: enough to
-- draw its branded login page. Nothing private.
create function public.public_clinic(p_slug text)
returns table (id uuid, name text, slug text, phone text, email text, address text,
               logo_url text, brand_color text, accent_color text, booking_note text)
language sql stable security definer
set search_path = ''
as $$
  select c.id, c.name, c.slug, c.phone, c.email, c.address,
         c.logo_url, c.brand_color, c.accent_color, c.booking_note
  from public.clinics c
  where c.slug = lower(trim(p_slug)) and c.status in ('setup', 'active');
$$;

-- ---------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------
create type public.pet_species as enum ('dog', 'cat', 'rabbit', 'bird', 'hamster', 'guinea_pig', 'reptile', 'other');
create type public.pet_sex as enum ('male', 'female', 'unknown');
create type public.appointment_status as enum ('requested', 'confirmed', 'declined', 'cancelled', 'completed', 'no_show');
create type public.appointment_source as enum ('portal', 'website', 'staff', 'phone', 'walk_in');
create type public.booking_request_status as enum ('new', 'converted', 'dismissed');

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------

-- A pet owner as a client of one clinic. user_id links a portal account;
-- walk-in clients the clinic adds have none until they register.
create table public.customers (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references public.clinics (id) on delete cascade,
  user_id     uuid references public.profiles (id) on delete set null,
  full_name   text not null check (length(trim(full_name)) between 2 and 120),
  phone       text check (phone is null or length(phone) <= 40),
  email       text check (email is null or length(email) <= 200),
  address     text check (address is null or length(address) <= 300),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (clinic_id, user_id),
  unique (id, clinic_id)
);
create index customers_clinic_name_idx on public.customers (clinic_id, full_name);
create index customers_user_idx on public.customers (user_id);

create table public.pets (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null,
  customer_id  uuid not null,
  name         text not null check (length(trim(name)) between 1 and 60),
  species      public.pet_species not null,
  breed        text check (breed is null or length(breed) <= 80),
  sex          public.pet_sex not null default 'unknown',
  neutered     boolean,
  birth_date   date,
  weight_kg    numeric(6, 2) check (weight_kg is null or weight_kg > 0),
  color        text check (color is null or length(color) <= 60),
  microchip    text check (microchip is null or length(microchip) <= 40),
  allergies    text check (allergies is null or length(allergies) <= 500),
  notes        text check (notes is null or length(notes) <= 1000),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  foreign key (customer_id, clinic_id) references public.customers (id, clinic_id) on delete cascade,
  unique (id, clinic_id)
);
create index pets_customer_idx on public.pets (customer_id);

-- Services the clinic books: name, how long, starting price.
create table public.appointment_types (
  id                uuid primary key default gen_random_uuid(),
  clinic_id         uuid not null references public.clinics (id) on delete cascade,
  name              text not null check (length(trim(name)) between 1 and 80),
  description       text check (description is null or length(description) <= 300),
  duration_minutes  int not null default 30 check (duration_minutes between 5 and 480),
  price             numeric(10, 2) check (price is null or price >= 0),
  online_booking    boolean not null default true,
  is_active         boolean not null default true,
  position          int not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, clinic_id)
);

create table public.appointments (
  id                   uuid primary key default gen_random_uuid(),
  clinic_id            uuid not null references public.clinics (id) on delete cascade,
  customer_id          uuid not null,
  pet_id               uuid not null,
  appointment_type_id  uuid,
  vet_id               uuid references public.profiles (id) on delete set null,
  status               public.appointment_status not null default 'requested',
  source               public.appointment_source not null default 'portal',
  requested_date       date,
  requested_time       time,
  start_at             timestamptz,
  end_at               timestamptz,
  owner_notes          text check (owner_notes is null or length(owner_notes) <= 1000),
  clinic_message       text check (clinic_message is null or length(clinic_message) <= 500),
  created_by           uuid references auth.users (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  foreign key (customer_id, clinic_id) references public.customers (id, clinic_id) on delete cascade,
  foreign key (pet_id, clinic_id) references public.pets (id, clinic_id) on delete cascade,
  foreign key (appointment_type_id, clinic_id) references public.appointment_types (id, clinic_id),
  check (status not in ('confirmed', 'completed', 'no_show') or (start_at is not null and end_at > start_at)),
  -- A vet cannot have two confirmed appointments that overlap.
  constraint appointments_no_double_booking exclude using gist (
    vet_id with =,
    tstzrange(start_at, end_at) with &&
  ) where (status = 'confirmed' and vet_id is not null)
);
create index appointments_clinic_start_idx on public.appointments (clinic_id, start_at);
create index appointments_clinic_status_idx on public.appointments (clinic_id, status);
create index appointments_customer_idx on public.appointments (customer_id);

-- Every status change, who made it and when.
create table public.appointment_events (
  id              bigint generated always as identity primary key,
  appointment_id  uuid not null references public.appointments (id) on delete cascade,
  clinic_id       uuid not null references public.clinics (id) on delete cascade,
  status          public.appointment_status not null,
  note            text,
  actor_id        uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now()
);
create index appointment_events_appt_idx on public.appointment_events (appointment_id, created_at);

-- Requests from the public clinic website (no account needed).
create table public.booking_requests (
  id                   uuid primary key default gen_random_uuid(),
  clinic_id            uuid not null references public.clinics (id) on delete cascade,
  owner_name           text not null check (length(trim(owner_name)) between 2 and 120),
  phone                text not null check (length(phone) between 7 and 40),
  email                text check (email is null or length(email) <= 200),
  returning_client     boolean not null default false,
  pet_name             text not null check (length(trim(pet_name)) between 1 and 60),
  species              text check (species is null or length(species) <= 40),
  breed                text check (breed is null or length(breed) <= 80),
  appointment_type_id  uuid references public.appointment_types (id) on delete set null,
  reason               text not null check (length(reason) between 1 and 120),
  preferred_date       date not null,
  preferred_time       time,
  notes                text check (notes is null or length(notes) <= 1000),
  status               public.booking_request_status not null default 'new',
  appointment_id       uuid references public.appointments (id) on delete set null,
  handled_by           uuid references auth.users (id) on delete set null,
  handled_at           timestamptz,
  created_at           timestamptz not null default now()
);
create index booking_requests_clinic_idx on public.booking_requests (clinic_id, status, created_at desc);

-- In-portal notifications for pet owners (email and SMS come later).
create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  clinic_id   uuid references public.clinics (id) on delete cascade,
  title       text not null,
  body        text,
  link        text,
  read_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create trigger customers_updated_at         before update on public.customers         for each row execute function public.set_updated_at();
create trigger pets_updated_at              before update on public.pets              for each row execute function public.set_updated_at();
create trigger appointment_types_updated_at before update on public.appointment_types for each row execute function public.set_updated_at();
create trigger appointments_updated_at      before update on public.appointments      for each row execute function public.set_updated_at();

-- The pet on an appointment must belong to that appointment's customer.
create function public.check_appointment_pet()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.pets where id = new.pet_id and customer_id = new.customer_id) then
    raise exception 'That pet does not belong to this client';
  end if;
  return new;
end;
$$;
create trigger appointments_pet_owner before insert or update of pet_id, customer_id on public.appointments
  for each row execute function public.check_appointment_pet();

-- Record every status change.
create function public.log_appointment_status()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status
     or new.start_at is distinct from old.start_at then
    insert into public.appointment_events (appointment_id, clinic_id, status, note, actor_id)
    values (new.id, new.clinic_id, new.status,
            case when tg_op = 'UPDATE' and new.status = old.status then 'Rescheduled' end,
            auth.uid());
  end if;
  return new;
end;
$$;
create trigger appointments_status_log after insert or update on public.appointments
  for each row execute function public.log_appointment_status();

-- Starter services for every clinic, new and existing.
create function public.seed_appointment_types(p_clinic_id uuid)
returns void
language sql security definer
set search_path = ''
as $$
  insert into public.appointment_types (clinic_id, name, description, duration_minutes, price, position)
  values
    (p_clinic_id, 'Consultation', 'Physical exam, history and a treatment plan.', 30, 500, 1),
    (p_clinic_id, 'Vaccination', 'Core vaccines with a record card.', 20, 800, 2),
    (p_clinic_id, 'Anti-rabies vaccine', 'Yearly rabies shot with certificate.', 15, 350, 3),
    (p_clinic_id, 'Deworming', 'Oral or topical, dosed by weight.', 15, 250, 4),
    (p_clinic_id, 'Laboratory tests', 'Blood count and chemistry.', 30, 900, 5),
    (p_clinic_id, 'Grooming', 'Bath, trim, nails and ears.', 60, 650, 6);
$$;

create function public.on_clinic_created()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  perform public.seed_appointment_types(new.id);
  return new;
end;
$$;
create trigger clinics_seed_types after insert on public.clinics
  for each row execute function public.on_clinic_created();

select public.seed_appointment_types(id) from public.clinics;

-- ---------------------------------------------------------------------
-- Access helpers
-- ---------------------------------------------------------------------

-- Staff who handle bookings: everyone except veterinary assistants.
create function public.can_manage_bookings(p_clinic_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.has_clinic_role(p_clinic_id,
    array['owner', 'admin', 'veterinarian', 'receptionist']::public.clinic_role[]);
$$;

-- The signed-in pet owner's customer record at an open clinic, or null.
create function public.my_customer_id(p_clinic_id uuid)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select cu.id
  from public.customers cu
  join public.clinics c on c.id = cu.clinic_id
  where cu.clinic_id = p_clinic_id
    and cu.user_id = auth.uid()
    and c.status in ('setup', 'active');
$$;

create function public.is_my_customer_record(p_customer_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.customers cu
    join public.clinics c on c.id = cu.clinic_id
    where cu.id = p_customer_id and cu.user_id = auth.uid()
      and c.status in ('setup', 'active')
  );
$$;

create function public.clinic_now_date(p_clinic_id uuid)
returns date
language sql stable security definer
set search_path = ''
as $$
  select (now() at time zone coalesce((select timezone from public.clinics where id = p_clinic_id), 'Asia/Manila'))::date;
$$;

-- Owner-facing date and time in the clinic's time zone, e.g. "Mon 7 Dec, 10:30 AM".
create function public.clinic_time_label(p_clinic_id uuid, p_at timestamptz)
returns text
language sql stable security definer
set search_path = ''
as $$
  select to_char(p_at at time zone coalesce((select timezone from public.clinics where id = p_clinic_id), 'Asia/Manila'),
                 'Dy FMDD Mon, FMHH12:MI AM');
$$;

create function public.notify_customer(p_customer_id uuid, p_title text, p_body text, p_link text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  cu public.customers;
begin
  select * into cu from public.customers where id = p_customer_id;
  if cu.user_id is not null then
    insert into public.notifications (user_id, clinic_id, title, body, link)
    values (cu.user_id, cu.clinic_id, p_title, p_body, p_link);
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Pet owner functions
-- ---------------------------------------------------------------------

-- Join a clinic from its portal. Links an existing client record with the
-- same (confirmed) email, so walk-in clients find their pets waiting.
create function public.join_clinic(p_slug text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_clinic uuid;
  v_id     uuid;
  u        auth.users;
  pr       public.profiles;
begin
  if auth.uid() is null then raise exception 'Please log in first' using errcode = '42501'; end if;
  select id into v_clinic from public.clinics where slug = lower(trim(p_slug)) and status in ('setup', 'active');
  if v_clinic is null then raise exception 'This clinic portal is not available'; end if;

  select id into v_id from public.customers where clinic_id = v_clinic and user_id = auth.uid();
  if v_id is not null then return v_id; end if;

  select * into u from auth.users where id = auth.uid();
  select * into pr from public.profiles where id = auth.uid();

  if u.email_confirmed_at is not null then
    update public.customers
       set user_id = auth.uid()
     where id = (select id from public.customers
                 where clinic_id = v_clinic and user_id is null and lower(email) = lower(u.email)
                 order by created_at limit 1)
    returning id into v_id;
  end if;

  if v_id is null then
    insert into public.customers (clinic_id, user_id, full_name, phone, email, created_by)
    values (v_clinic, auth.uid(),
            coalesce(nullif(trim(pr.full_name), ''), split_part(u.email, '@', 1)),
            pr.phone, u.email, auth.uid())
    returning id into v_id;
  end if;

  insert into public.audit_logs (clinic_id, actor_id, action, entity_type, entity_id, details)
  values (v_clinic, auth.uid(), 'customer.joined', 'customer', v_id::text, jsonb_build_object('email', u.email));
  return v_id;
end;
$$;

-- Clinics where the signed-in person is a client.
create function public.my_clinics()
returns table (clinic_id uuid, name text, slug text, brand_color text, accent_color text, logo_url text)
language sql stable security definer
set search_path = ''
as $$
  select c.id, c.name, c.slug, c.brand_color, c.accent_color, c.logo_url
  from public.customers cu join public.clinics c on c.id = cu.clinic_id
  where cu.user_id = auth.uid() and c.status in ('setup', 'active')
  order by c.name;
$$;

create function public.request_appointment(
  p_clinic_id uuid, p_pet_id uuid, p_type_id uuid,
  p_date date, p_time time, p_notes text default null
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_customer uuid := public.my_customer_id(p_clinic_id);
  v_today    date := public.clinic_now_date(p_clinic_id);
  v_id       uuid;
begin
  if v_customer is null then raise exception 'Join this clinic before booking' using errcode = '42501'; end if;
  if not exists (select 1 from public.pets where id = p_pet_id and customer_id = v_customer and is_active) then
    raise exception 'Choose one of your pets';
  end if;
  if not exists (select 1 from public.appointment_types
                 where id = p_type_id and clinic_id = p_clinic_id and is_active and online_booking) then
    raise exception 'That service cannot be booked online';
  end if;
  if p_date is null or p_date < v_today or p_date > v_today + 90 then
    raise exception 'Choose a date between today and the next 90 days';
  end if;
  if (select count(*) from public.appointments
      where customer_id = v_customer and status = 'requested') >= 5 then
    raise exception 'You have several requests waiting. Please wait for the clinic to reply.';
  end if;

  insert into public.appointments (clinic_id, customer_id, pet_id, appointment_type_id, status, source,
                                   requested_date, requested_time, owner_notes, created_by)
  values (p_clinic_id, v_customer, p_pet_id, p_type_id, 'requested', 'portal',
          p_date, p_time, nullif(trim(p_notes), ''), auth.uid())
  returning id into v_id;

  insert into public.audit_logs (clinic_id, actor_id, action, entity_type, entity_id)
  values (p_clinic_id, auth.uid(), 'appointment.requested', 'appointment', v_id::text);
  return v_id;
end;
$$;

create function public.cancel_my_appointment(p_appointment_id uuid, p_reason text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  a public.appointments;
begin
  select * into a from public.appointments where id = p_appointment_id for update;
  if a.id is null or not public.is_my_customer_record(a.customer_id) then
    raise exception 'Appointment not found';
  end if;
  if a.status not in ('requested', 'confirmed') then raise exception 'This appointment can no longer be cancelled'; end if;
  if a.start_at is not null and a.start_at <= now() then raise exception 'This appointment has already started'; end if;

  update public.appointments
     set status = 'cancelled',
         owner_notes = concat_ws(E'\n', owner_notes, 'Cancelled by owner' || coalesce(': ' || nullif(trim(p_reason), ''), ''))
   where id = a.id;
  insert into public.audit_logs (clinic_id, actor_id, action, entity_type, entity_id)
  values (a.clinic_id, auth.uid(), 'appointment.cancelled_by_owner', 'appointment', a.id::text);
end;
$$;

-- ---------------------------------------------------------------------
-- Public website: booking requests without an account
-- ---------------------------------------------------------------------
create function public.submit_booking_request(
  p_clinic_slug text, p_owner_name text, p_phone text, p_email text,
  p_pet_name text, p_species text, p_breed text, p_reason text,
  p_preferred_date date, p_preferred_time time, p_notes text, p_returning boolean default false
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_clinic uuid;
  v_today  date;
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_type   uuid;
  v_id     uuid;
begin
  select id into v_clinic from public.clinics where slug = lower(trim(p_clinic_slug)) and status in ('setup', 'active');
  if v_clinic is null then raise exception 'This clinic is not accepting online requests'; end if;
  v_today := public.clinic_now_date(v_clinic);

  if length(v_digits) < 7 then raise exception 'Enter a valid mobile number'; end if;
  if p_preferred_date is null or p_preferred_date < v_today or p_preferred_date > v_today + 90 then
    raise exception 'Choose a date between today and the next 90 days';
  end if;
  -- Simple abuse limits: 3 open requests per phone, 40 per clinic per hour.
  if (select count(*) from public.booking_requests
      where clinic_id = v_clinic and status = 'new'
        and regexp_replace(phone, '\D', '', 'g') = v_digits) >= 3 then
    raise exception 'You already have requests waiting. The clinic will contact you soon.';
  end if;
  if (select count(*) from public.booking_requests
      where clinic_id = v_clinic and created_at > now() - interval '1 hour') >= 40 then
    raise exception 'Too many requests right now. Please call the clinic.';
  end if;

  select id into v_type from public.appointment_types
   where clinic_id = v_clinic and is_active and lower(name) = lower(trim(p_reason)) limit 1;

  insert into public.booking_requests (clinic_id, owner_name, phone, email, returning_client, pet_name, species, breed,
                                       appointment_type_id, reason, preferred_date, preferred_time, notes)
  values (v_clinic, left(trim(p_owner_name), 120), left(trim(p_phone), 40), nullif(left(trim(p_email), 200), ''),
          coalesce(p_returning, false), left(trim(p_pet_name), 60), nullif(left(trim(p_species), 40), ''),
          nullif(left(trim(p_breed), 80), ''), v_type, left(trim(p_reason), 120),
          p_preferred_date, p_preferred_time, nullif(left(trim(p_notes), 1000), ''))
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------
-- Staff functions
-- ---------------------------------------------------------------------
create function public.require_booking_staff(p_clinic_id uuid)
returns void
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.can_manage_bookings(p_clinic_id) then
    raise exception 'You are not allowed to manage appointments' using errcode = '42501';
  end if;
end;
$$;

-- Confirm a request, or reschedule a confirmed appointment, at a date,
-- time and vet. Also used for bookings staff make directly.
create function public.confirm_appointment(
  p_appointment_id uuid, p_date date, p_time time, p_vet_id uuid,
  p_duration_minutes int default null, p_message text default null
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  a        public.appointments;
  v_tz     text;
  v_start  timestamptz;
  v_mins   int;
  v_pet    text;
  v_vet    text;
  v_was    public.appointment_status;
begin
  select * into a from public.appointments where id = p_appointment_id for update;
  if a.id is null then raise exception 'Appointment not found'; end if;
  perform public.require_booking_staff(a.clinic_id);
  if a.status not in ('requested', 'confirmed') then raise exception 'Only requested or confirmed appointments can be scheduled'; end if;
  if p_date is null or p_time is null then raise exception 'Choose a date and time'; end if;
  if p_vet_id is not null and not exists (
      select 1 from public.clinic_members
      where clinic_id = a.clinic_id and user_id = p_vet_id and is_active
        and role in ('veterinarian', 'owner', 'admin')) then
    raise exception 'Choose a veterinarian from this clinic';
  end if;

  select timezone into v_tz from public.clinics where id = a.clinic_id;
  v_start := (p_date + p_time) at time zone v_tz;
  v_mins := coalesce(p_duration_minutes,
                     (select duration_minutes from public.appointment_types where id = a.appointment_type_id), 30);
  if v_mins not between 5 and 480 then raise exception 'Duration must be between 5 and 480 minutes'; end if;
  v_was := a.status;

  begin
    update public.appointments
       set status = 'confirmed', start_at = v_start, end_at = v_start + make_interval(mins => v_mins),
           vet_id = p_vet_id, clinic_message = coalesce(nullif(trim(p_message), ''), clinic_message)
     where id = a.id;
  exception when exclusion_violation then
    raise exception 'That vet already has an appointment at this time. Choose another time or vet.';
  end;

  select name into v_pet from public.pets where id = a.pet_id;
  select full_name into v_vet from public.profiles where id = p_vet_id;
  perform public.notify_customer(a.customer_id,
    case when v_was = 'confirmed' then v_pet || '’s appointment was moved' else v_pet || '’s appointment is confirmed' end,
    public.clinic_time_label(a.clinic_id, v_start) || coalesce(' with ' || nullif(v_vet, ''), '')
      || coalesce('. ' || nullif(trim(p_message), ''), ''),
    'appointments');
  perform public.log_event(a.clinic_id,
    case when v_was = 'confirmed' then 'appointment.rescheduled' else 'appointment.confirmed' end,
    'appointment', a.id::text, jsonb_build_object('start_at', v_start, 'vet_id', p_vet_id));
end;
$$;

create function public.decline_appointment(p_appointment_id uuid, p_reason text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  a     public.appointments;
  v_pet text;
begin
  select * into a from public.appointments where id = p_appointment_id for update;
  if a.id is null then raise exception 'Appointment not found'; end if;
  perform public.require_booking_staff(a.clinic_id);
  if a.status <> 'requested' then raise exception 'Only requests can be declined. Cancel a confirmed appointment instead.'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give the owner a reason'; end if;

  update public.appointments set status = 'declined', clinic_message = trim(p_reason) where id = a.id;
  select name into v_pet from public.pets where id = a.pet_id;
  perform public.notify_customer(a.customer_id, 'Request for ' || v_pet || ' declined', trim(p_reason), 'appointments');
  perform public.log_event(a.clinic_id, 'appointment.declined', 'appointment', a.id::text,
                           jsonb_build_object('reason', trim(p_reason)));
end;
$$;

-- Completed, no-show, or cancelled by the clinic.
create function public.set_appointment_outcome(p_appointment_id uuid, p_status public.appointment_status, p_message text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  a     public.appointments;
  v_pet text;
begin
  select * into a from public.appointments where id = p_appointment_id for update;
  if a.id is null then raise exception 'Appointment not found'; end if;
  perform public.require_booking_staff(a.clinic_id);
  if p_status not in ('completed', 'no_show', 'cancelled') then raise exception 'Use confirm or decline for that change'; end if;
  if p_status in ('completed', 'no_show') and a.status <> 'confirmed' then
    raise exception 'Only confirmed appointments can be completed or marked as no-show';
  end if;
  if p_status = 'cancelled' and a.status not in ('requested', 'confirmed') then
    raise exception 'This appointment is already closed';
  end if;

  update public.appointments
     set status = p_status, clinic_message = coalesce(nullif(trim(p_message), ''), clinic_message)
   where id = a.id;

  if p_status = 'cancelled' then
    select name into v_pet from public.pets where id = a.pet_id;
    perform public.notify_customer(a.customer_id, v_pet || '’s appointment was cancelled by the clinic',
                                   coalesce(nullif(trim(p_message), ''), 'Please contact the clinic to rebook.'), 'appointments');
  end if;
  perform public.log_event(a.clinic_id, 'appointment.' || p_status::text, 'appointment', a.id::text);
end;
$$;

-- Staff book directly for a client (phone or walk-in), confirmed at once.
create function public.book_appointment_for_customer(
  p_customer_id uuid, p_pet_id uuid, p_type_id uuid, p_date date, p_time time,
  p_vet_id uuid, p_source public.appointment_source default 'staff', p_message text default null
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_clinic uuid;
  v_id     uuid;
begin
  select clinic_id into v_clinic from public.customers where id = p_customer_id;
  if v_clinic is null then raise exception 'Client not found'; end if;
  perform public.require_booking_staff(v_clinic);
  if p_source in ('portal', 'website') then raise exception 'Choose staff, phone or walk-in'; end if;

  insert into public.appointments (clinic_id, customer_id, pet_id, appointment_type_id, status, source,
                                   requested_date, requested_time, created_by)
  values (v_clinic, p_customer_id, p_pet_id, p_type_id, 'requested', p_source, p_date, p_time, auth.uid())
  returning id into v_id;
  perform public.confirm_appointment(v_id, p_date, p_time, p_vet_id, null, p_message);
  return v_id;
end;
$$;

-- Turn a website request into a client, pet and appointment request.
-- Reuses an existing client or pet when staff pick one.
create function public.convert_booking_request(p_request_id uuid, p_customer_id uuid default null, p_pet_id uuid default null)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  r          public.booking_requests;
  v_customer uuid := p_customer_id;
  v_pet      uuid := p_pet_id;
  v_species  public.pet_species;
  v_appt     uuid;
begin
  select * into r from public.booking_requests where id = p_request_id for update;
  if r.id is null then raise exception 'Request not found'; end if;
  perform public.require_booking_staff(r.clinic_id);
  if r.status <> 'new' then raise exception 'This request was already handled'; end if;

  if v_customer is null then
    insert into public.customers (clinic_id, full_name, phone, email, created_by)
    values (r.clinic_id, r.owner_name, r.phone, r.email, auth.uid())
    returning id into v_customer;
  elsif not exists (select 1 from public.customers where id = v_customer and clinic_id = r.clinic_id) then
    raise exception 'Client not found';
  end if;

  if v_pet is null then
    v_species := case lower(coalesce(r.species, ''))
      when 'dog' then 'dog' when 'cat' then 'cat' when 'rabbit' then 'rabbit' when 'bird' then 'bird'
      else 'other' end;
    insert into public.pets (clinic_id, customer_id, name, species, breed)
    values (r.clinic_id, v_customer, r.pet_name, v_species, r.breed)
    returning id into v_pet;
  end if;

  insert into public.appointments (clinic_id, customer_id, pet_id, appointment_type_id, status, source,
                                   requested_date, requested_time, owner_notes, created_by)
  values (r.clinic_id, v_customer, v_pet, r.appointment_type_id, 'requested', 'website',
          r.preferred_date, r.preferred_time,
          nullif(concat_ws(E'\n', 'Reason: ' || r.reason, r.notes), ''), auth.uid())
  returning id into v_appt;

  update public.booking_requests
     set status = 'converted', appointment_id = v_appt, handled_by = auth.uid(), handled_at = now()
   where id = r.id;
  perform public.log_event(r.clinic_id, 'booking_request.converted', 'booking_request', r.id::text);
  return v_appt;
end;
$$;

create function public.dismiss_booking_request(p_request_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  r public.booking_requests;
begin
  select * into r from public.booking_requests where id = p_request_id for update;
  if r.id is null then raise exception 'Request not found'; end if;
  perform public.require_booking_staff(r.clinic_id);
  if r.status <> 'new' then raise exception 'This request was already handled'; end if;
  update public.booking_requests set status = 'dismissed', handled_by = auth.uid(), handled_at = now() where id = r.id;
  perform public.log_event(r.clinic_id, 'booking_request.dismissed', 'booking_request', r.id::text);
end;
$$;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
alter table public.customers         enable row level security;
alter table public.pets              enable row level security;
alter table public.appointment_types enable row level security;
alter table public.appointments      enable row level security;
alter table public.appointment_events enable row level security;
alter table public.booking_requests  enable row level security;
alter table public.notifications     enable row level security;

-- customers: clinic staff manage; an owner reads their own record.
create policy "customers: staff read" on public.customers
  for select to authenticated using (public.is_clinic_member(clinic_id) or public.is_my_customer_record(id));
create policy "customers: staff add" on public.customers
  for insert to authenticated with check (public.can_manage_bookings(clinic_id) and user_id is null);
create policy "customers: staff edit" on public.customers
  for update to authenticated using (public.can_manage_bookings(clinic_id)) with check (public.can_manage_bookings(clinic_id));
create policy "customers: managers delete" on public.customers
  for delete to authenticated using (public.has_clinic_role(clinic_id, array['owner', 'admin']::public.clinic_role[]));

-- pets: staff manage; owners read, add and edit their own.
create policy "pets: read" on public.pets
  for select to authenticated using (public.is_clinic_member(clinic_id) or public.is_my_customer_record(customer_id));
create policy "pets: add" on public.pets
  for insert to authenticated with check (public.can_manage_bookings(clinic_id) or public.is_my_customer_record(customer_id));
create policy "pets: edit" on public.pets
  for update to authenticated
  using (public.can_manage_bookings(clinic_id) or public.is_my_customer_record(customer_id))
  with check (public.can_manage_bookings(clinic_id) or public.is_my_customer_record(customer_id));

-- appointment_types: staff read all; owners and admins manage; clients see what they can book.
create policy "appointment_types: staff read" on public.appointment_types
  for select to authenticated using (
    public.is_clinic_member(clinic_id)
    or (is_active and online_booking and public.my_customer_id(clinic_id) is not null)
  );
create policy "appointment_types: managers write" on public.appointment_types
  for all to authenticated
  using (public.has_clinic_role(clinic_id, array['owner', 'admin']::public.clinic_role[]))
  with check (public.has_clinic_role(clinic_id, array['owner', 'admin']::public.clinic_role[]));

-- appointments: staff read; owners read their own. Changes only through functions.
create policy "appointments: read" on public.appointments
  for select to authenticated using (public.is_clinic_member(clinic_id) or public.is_my_customer_record(customer_id));

create policy "appointment_events: staff read" on public.appointment_events
  for select to authenticated using (public.is_clinic_member(clinic_id));

create policy "booking_requests: staff read" on public.booking_requests
  for select to authenticated using (public.can_manage_bookings(clinic_id));

create policy "notifications: own" on public.notifications
  for select to authenticated using (user_id = auth.uid());
create policy "notifications: mark read" on public.notifications
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Staff see the names of clinic clients' accounts only through customers;
-- owners can see the vets on their appointments.
create policy "profiles: clients see their vets" on public.profiles
  for select to authenticated using (
    exists (select 1 from public.appointments a
            where a.vet_id = profiles.id and public.is_my_customer_record(a.customer_id))
  );
create policy "profiles: staff read clinic vets" on public.profiles
  for select to authenticated using (
    exists (select 1 from public.clinic_members m
            where m.user_id = profiles.id and public.is_clinic_member(m.clinic_id))
  );

-- ---------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------
revoke all on public.customers, public.pets, public.appointment_types, public.appointments,
              public.appointment_events, public.booking_requests, public.notifications
  from anon, authenticated;

grant select on public.customers, public.pets, public.appointment_types, public.appointments,
                public.appointment_events, public.booking_requests, public.notifications
  to authenticated;

grant insert (clinic_id, full_name, phone, email, address) on public.customers to authenticated;
grant update (full_name, phone, email, address) on public.customers to authenticated;
grant delete on public.customers to authenticated;

grant insert (clinic_id, customer_id, name, species, breed, sex, neutered, birth_date, weight_kg,
              color, microchip, allergies, notes) on public.pets to authenticated;
grant update (name, species, breed, sex, neutered, birth_date, weight_kg, color, microchip,
              allergies, notes, is_active) on public.pets to authenticated;

grant insert (clinic_id, name, description, duration_minutes, price, online_booking, is_active, position)
  on public.appointment_types to authenticated;
grant update (name, description, duration_minutes, price, online_booking, is_active, position)
  on public.appointment_types to authenticated;
grant delete on public.appointment_types to authenticated;

grant update (read_at) on public.notifications to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.public_clinic(text) to anon, authenticated;
grant execute on function public.submit_booking_request(text, text, text, text, text, text, text, text, date, time, text, boolean)
  to anon, authenticated;
grant execute on function
  public.can_manage_bookings(uuid),
  public.my_customer_id(uuid),
  public.is_my_customer_record(uuid),
  public.clinic_now_date(uuid),
  public.join_clinic(text),
  public.my_clinics(),
  public.request_appointment(uuid, uuid, uuid, date, time, text),
  public.cancel_my_appointment(uuid, text),
  public.confirm_appointment(uuid, date, time, uuid, int, text),
  public.decline_appointment(uuid, text),
  public.set_appointment_outcome(uuid, public.appointment_status, text),
  public.book_appointment_for_customer(uuid, uuid, uuid, date, time, uuid, public.appointment_source, text),
  public.convert_booking_request(uuid, uuid, uuid),
  public.dismiss_booking_request(uuid)
  to authenticated;
revoke execute on function
  public.seed_appointment_types(uuid), public.notify_customer(uuid, text, text, text),
  public.clinic_time_label(uuid, timestamptz), public.require_booking_staff(uuid)
  from authenticated;
