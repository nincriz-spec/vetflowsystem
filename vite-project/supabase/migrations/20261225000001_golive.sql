-- Go-live features: consent forms, treatment estimates, daily cash closing,
-- vet schedules, holiday closures, thank-you cards, lab values with flags,
-- and marking a pet as passed away.

-- =====================================================================
-- Consent forms (agreed at the counter on a tablet; no signature image)
-- =====================================================================
create table if not exists public.consent_forms (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null references public.clinics (id) on delete cascade,
  pet_id       uuid not null,
  kind         text not null check (kind in ('surgery', 'boarding', 'grooming', 'other')),
  title        text not null check (length(trim(title)) between 1 and 120),
  body         text not null check (length(body) between 1 and 6000),
  agreed_name  text not null check (length(trim(agreed_name)) between 1 and 120),
  agreed_at    timestamptz not null default now(),
  recorded_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  foreign key (pet_id, clinic_id) references public.pets (id, clinic_id) on delete cascade
);
create index if not exists consent_forms_pet_idx on public.consent_forms (pet_id, agreed_at desc);
alter table public.consent_forms enable row level security;
create policy "consent_forms: staff read" on public.consent_forms for select to authenticated
  using (public.is_clinic_member(clinic_id));
create policy "consent_forms: owner reads own" on public.consent_forms for select to authenticated
  using (exists (select 1 from public.pets p where p.id = pet_id and public.is_my_customer_record(p.customer_id)));
create policy "consent_forms: staff add" on public.consent_forms for insert to authenticated
  with check (public.can_manage_bookings(clinic_id) or public.has_clinic_role(clinic_id, array['veterinarian']::public.clinic_role[]));
revoke all on public.consent_forms from anon, authenticated;
grant select on public.consent_forms to authenticated;
grant insert (clinic_id, pet_id, kind, title, body, agreed_name) on public.consent_forms to authenticated;

-- =====================================================================
-- Estimates before treatment (owner approves on their phone)
-- =====================================================================
create table if not exists public.estimates (
  id            uuid primary key default gen_random_uuid(),
  clinic_id     uuid not null references public.clinics (id) on delete cascade,
  pet_id        uuid not null,
  title         text not null check (length(trim(title)) between 1 and 120),
  items         jsonb not null default '[]' check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 30),
  total_low     numeric(12, 2) not null check (total_low >= 0),
  total_high    numeric(12, 2) not null check (total_high >= total_low),
  note          text check (note is null or length(note) <= 500),
  status        text not null default 'sent' check (status in ('sent', 'approved', 'question', 'declined')),
  owner_message text check (owner_message is null or length(owner_message) <= 500),
  created_by    uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  responded_at  timestamptz,
  foreign key (pet_id, clinic_id) references public.pets (id, clinic_id) on delete cascade
);
create index if not exists estimates_pet_idx on public.estimates (pet_id, created_at desc);
alter table public.estimates enable row level security;
create policy "estimates: staff read" on public.estimates for select to authenticated using (public.is_clinic_member(clinic_id));
create policy "estimates: owner reads own" on public.estimates for select to authenticated
  using (exists (select 1 from public.pets p where p.id = pet_id and public.is_my_customer_record(p.customer_id)));
revoke all on public.estimates from anon, authenticated;
grant select on public.estimates to authenticated;

-- Staff send an estimate; the owner gets a notification.
create or replace function public.send_estimate(p_pet_id uuid, p_title text, p_items jsonb, p_note text default null)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare v_pet public.pets; v_low numeric := 0; v_high numeric := 0; v_id uuid; it jsonb; v_cust public.customers;
begin
  select * into v_pet from public.pets where id = p_pet_id;
  if v_pet.id is null or not (public.can_manage_bookings(v_pet.clinic_id)
     or public.has_clinic_role(v_pet.clinic_id, array['veterinarian']::public.clinic_role[])) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then raise exception 'Add at least one item.'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    if length(trim(coalesce(it->>'label', ''))) = 0 then raise exception 'Every item needs a name.'; end if;
    if (it->>'low')::numeric < 0 or coalesce((it->>'high')::numeric, (it->>'low')::numeric) < (it->>'low')::numeric then
      raise exception 'Check the amounts for %.', it->>'label';
    end if;
    v_low := v_low + (it->>'low')::numeric;
    v_high := v_high + coalesce((it->>'high')::numeric, (it->>'low')::numeric);
  end loop;
  insert into public.estimates (clinic_id, pet_id, title, items, total_low, total_high, note)
  values (v_pet.clinic_id, v_pet.id, trim(p_title), p_items, v_low, v_high, nullif(trim(coalesce(p_note, '')), ''))
  returning id into v_id;
  select * into v_cust from public.customers where id = v_pet.customer_id;
  if v_cust.user_id is not null then
    perform public.notify_customer(v_cust.id, 'Estimate for ' || v_pet.name || ': ' || trim(p_title),
      'Please review and approve it in your account.', '/account/estimates');
  end if;
  perform public.log_event(v_pet.clinic_id, 'estimate.sent', 'estimates', v_id::text);
  return v_id;
end;
$$;

-- The owner approves, declines or asks a question.
create or replace function public.respond_estimate(p_id uuid, p_action text, p_message text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare e public.estimates; v_pet public.pets;
begin
  select * into e from public.estimates where id = p_id;
  select * into v_pet from public.pets where id = e.pet_id;
  if e.id is null or not public.is_my_customer_record(v_pet.customer_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_action not in ('approved', 'question', 'declined') then raise exception 'Unknown answer'; end if;
  if p_action = 'question' and length(trim(coalesce(p_message, ''))) = 0 then raise exception 'Type your question.'; end if;
  if e.status = 'approved' and p_action <> 'question' then raise exception 'This estimate is already approved.'; end if;
  update public.estimates set status = p_action, owner_message = nullif(trim(coalesce(p_message, '')), ''), responded_at = now() where id = p_id;
end;
$$;

-- =====================================================================
-- Daily cash closing
-- =====================================================================
create table if not exists public.cash_closings (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references public.clinics (id) on delete cascade,
  day         date not null,
  recorded    jsonb not null,
  counted     jsonb not null,
  difference  numeric(12, 2) not null,
  note        text check (note is null or length(note) <= 500),
  closed_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  closed_at   timestamptz not null default now(),
  unique (clinic_id, day)
);
alter table public.cash_closings enable row level security;
create policy "cash_closings: billing staff read" on public.cash_closings for select to authenticated
  using (public.can_manage_bookings(clinic_id));
revoke all on public.cash_closings from anon, authenticated;
grant select on public.cash_closings to authenticated;

-- What was recorded per payment method on a day (not voided).
create or replace function public.day_takings(p_clinic_id uuid, p_day date)
returns table (method public.payment_method, amount numeric)
language sql stable security definer
set search_path = ''
as $$
  select p.method, sum(p.amount)
  from public.clinic_payments p
  where p.clinic_id = p_clinic_id and p.paid_on = p_day and p.voided_at is null and public.can_manage_bookings(p_clinic_id)
  group by p.method order by p.method;
$$;

-- Close the day: compare the counted money with what was recorded.
create or replace function public.close_day(p_clinic_id uuid, p_day date, p_counted jsonb, p_note text default null)
returns numeric
language plpgsql security definer
set search_path = ''
as $$
declare v_rec jsonb; v_diff numeric; v_rec_total numeric; v_cnt_total numeric := 0; k text;
begin
  if not public.can_manage_bookings(p_clinic_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if jsonb_typeof(p_counted) <> 'object' then raise exception 'Enter the counted amounts.'; end if;
  select coalesce(jsonb_object_agg(method, amount), '{}'::jsonb), coalesce(sum(amount), 0) into v_rec, v_rec_total
  from public.day_takings(p_clinic_id, p_day);
  for k in select jsonb_object_keys(p_counted) loop
    if (p_counted->>k)::numeric < 0 then raise exception 'Amounts can''t be negative.'; end if;
    v_cnt_total := v_cnt_total + (p_counted->>k)::numeric;
  end loop;
  v_diff := v_cnt_total - v_rec_total;
  if v_diff <> 0 and length(trim(coalesce(p_note, ''))) = 0 then
    raise exception 'The count doesn''t match (%). Add a note before closing.', to_char(v_diff, 'FMPHP999G999G990D00');
  end if;
  insert into public.cash_closings (clinic_id, day, recorded, counted, difference, note)
  values (p_clinic_id, p_day, v_rec, p_counted, v_diff, nullif(trim(coalesce(p_note, '')), ''))
  on conflict (clinic_id, day) do update set recorded = excluded.recorded, counted = excluded.counted,
    difference = excluded.difference, note = excluded.note, closed_by = auth.uid(), closed_at = now();
  perform public.log_event(p_clinic_id, 'cash.closed', 'cash_closings', p_day::text);
  return v_diff;
end;
$$;

-- =====================================================================
-- Vet schedules and holiday closures
-- =====================================================================
create table if not exists public.vet_schedules (
  clinic_id  uuid not null references public.clinics (id) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  weekday    int not null check (weekday between 0 and 6), -- 0 = Sunday
  start_time time not null,
  end_time   time not null check (end_time > start_time),
  primary key (clinic_id, user_id, weekday)
);
alter table public.vet_schedules enable row level security;
create policy "vet_schedules: staff read" on public.vet_schedules for select to authenticated using (public.is_clinic_member(clinic_id));
create policy "vet_schedules: managers write" on public.vet_schedules for all to authenticated
  using (public.has_clinic_role(clinic_id, array['owner', 'admin']::public.clinic_role[]))
  with check (public.has_clinic_role(clinic_id, array['owner', 'admin']::public.clinic_role[])
              and exists (select 1 from public.clinic_members m where m.clinic_id = vet_schedules.clinic_id and m.user_id = vet_schedules.user_id));
revoke all on public.vet_schedules from anon, authenticated;
grant select, insert, update, delete on public.vet_schedules to authenticated;

create table if not exists public.clinic_closures (
  clinic_id uuid not null references public.clinics (id) on delete cascade,
  day       date not null,
  note      text check (note is null or length(note) <= 80),
  primary key (clinic_id, day)
);
alter table public.clinic_closures enable row level security;
create policy "clinic_closures: staff read" on public.clinic_closures for select to authenticated using (public.is_clinic_member(clinic_id));
create policy "clinic_closures: managers write" on public.clinic_closures for all to authenticated
  using (public.has_clinic_role(clinic_id, array['owner', 'admin']::public.clinic_role[]))
  with check (public.has_clinic_role(clinic_id, array['owner', 'admin']::public.clinic_role[]));
revoke all on public.clinic_closures from anon, authenticated;
grant select, insert, delete on public.clinic_closures to authenticated;

-- For the website: which vets work which days, and upcoming closed days.
create or replace function public.public_clinic_calendar(p_slug text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'schedule', coalesce((select jsonb_agg(jsonb_build_object('vet', pr.full_name, 'weekday', s.weekday,
                  'start', to_char(s.start_time, 'HH24:MI'), 'end', to_char(s.end_time, 'HH24:MI')) order by s.weekday, pr.full_name)
                from public.vet_schedules s join public.profiles pr on pr.id = s.user_id
                join public.clinic_members m on m.clinic_id = s.clinic_id and m.user_id = s.user_id and m.is_active
                where s.clinic_id = c.id), '[]'::jsonb),
    'closures', coalesce((select jsonb_agg(jsonb_build_object('day', x.day, 'note', x.note) order by x.day)
                from public.clinic_closures x where x.clinic_id = c.id and x.day >= (now() at time zone c.timezone)::date), '[]'::jsonb))
  from public.clinics c where c.slug = p_slug and c.status in ('setup', 'active');
$$;

-- No bookings on closed days, however they arrive.
create or replace function public.block_closed_days()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare v_day date; v_note text;
begin
  v_day := (to_jsonb(new) ->> case when tg_table_name = 'booking_requests' then 'preferred_date' else 'requested_date' end)::date;
  if v_day is null then return new; end if;
  select coalesce(note, 'Closed') into v_note from public.clinic_closures where clinic_id = new.clinic_id and day = v_day;
  if found then
    raise exception 'The clinic is closed on % (%). Please pick another day.', to_char(v_day, 'FMMon FMDD'), v_note;
  end if;
  return new;
end;
$$;
drop trigger if exists booking_requests_closed on public.booking_requests;
create trigger booking_requests_closed before insert on public.booking_requests for each row execute function public.block_closed_days();
drop trigger if exists appointments_closed on public.appointments;
create trigger appointments_closed before insert on public.appointments for each row
  when (new.status = 'requested') execute function public.block_closed_days();

-- =====================================================================
-- Thank-you card after a visit
-- =====================================================================
create or replace function public.send_thank_you(p_pet_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare v_pet public.pets; v_cust public.customers; v_due date; v_vax text; v_title text;
begin
  select * into v_pet from public.pets where id = p_pet_id;
  if v_pet.id is null or not public.is_clinic_member(v_pet.clinic_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into v_cust from public.customers where id = v_pet.customer_id;
  if v_cust.user_id is null then raise exception 'This client has no account on your website yet. Print the card instead.'; end if;
  v_title := 'Thanks for visiting, ' || v_pet.name || '! 💛';
  if exists (select 1 from public.notifications n where n.user_id = v_cust.user_id and n.title = v_title and n.created_at > now() - interval '20 hours') then
    raise exception 'A thank-you card was already sent today.';
  end if;
  select v.next_due, v.vaccine into v_due, v_vax from public.vaccinations v
  where v.pet_id = v_pet.id and v.next_due >= public.clinic_local_date(v_pet.clinic_id) order by v.next_due limit 1;
  perform public.notify_customer(v_cust.id, v_title,
    'You were very brave today.' || case when v_due is not null then ' Next ' || v_vax || ': ' || to_char(v_due, 'FMMon FMDD, YYYY') || '.' else '' end,
    '/account/pets/' || v_pet.id);
end;
$$;

-- =====================================================================
-- Lab values with normal ranges (flagged when outside)
-- =====================================================================
alter table public.lab_results
  add column if not exists lab_values jsonb check (lab_values is null or (jsonb_typeof(lab_values) = 'array' and jsonb_array_length(lab_values) <= 40));
grant insert (lab_values) on public.lab_results to authenticated;
grant update (lab_values) on public.lab_results to authenticated;

-- =====================================================================
-- When a pet passes away
-- =====================================================================
alter table public.pets add column if not exists passed_on date;
grant update (passed_on) on public.pets to authenticated;

create or replace function public.mark_pet_passed(p_pet_id uuid, p_day date, p_send_card boolean default false)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare v_pet public.pets; v_cust public.customers;
begin
  select * into v_pet from public.pets where id = p_pet_id;
  if v_pet.id is null or not public.can_manage_bookings(v_pet.clinic_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_day is null or p_day > public.clinic_local_date(v_pet.clinic_id) then raise exception 'Choose the date.'; end if;
  -- Stop everything that could send a painful reminder.
  update public.pets set passed_on = p_day, is_active = false where id = p_pet_id;
  update public.pet_medications set end_date = least(coalesce(end_date, p_day), p_day) where pet_id = p_pet_id and (end_date is null or end_date > p_day);
  update public.appointments set status = 'cancelled' where pet_id = p_pet_id and status in ('requested', 'confirmed') and coalesce(start_at::date, requested_date) >= p_day;
  if p_send_card then
    select * into v_cust from public.customers where id = v_pet.customer_id;
    if v_cust.user_id is not null then
      perform public.notify_customer(v_cust.id, 'Thinking of you and ' || v_pet.name || ' 🌈',
        'Everyone at the clinic is so sorry for your loss. ' || v_pet.name || ' was loved, and will be remembered.', null);
    end if;
  end if;
  perform public.log_event(v_pet.clinic_id, 'pet.passed', 'pets', v_pet.id::text);
end;
$$;

-- =====================================================================
-- Who may call what
-- =====================================================================
revoke all on function public.send_estimate(uuid, text, jsonb, text) from public, anon;
revoke all on function public.respond_estimate(uuid, text, text) from public, anon;
revoke all on function public.day_takings(uuid, date) from public, anon;
revoke all on function public.close_day(uuid, date, jsonb, text) from public, anon;
revoke all on function public.public_clinic_calendar(text) from public;
revoke all on function public.send_thank_you(uuid) from public, anon;
revoke all on function public.mark_pet_passed(uuid, date, boolean) from public, anon;
grant execute on function public.send_estimate(uuid, text, jsonb, text) to authenticated;
grant execute on function public.respond_estimate(uuid, text, text) to authenticated;
grant execute on function public.day_takings(uuid, date) to authenticated;
grant execute on function public.close_day(uuid, date, jsonb, text) to authenticated;
grant execute on function public.public_clinic_calendar(text) to anon, authenticated;
grant execute on function public.send_thank_you(uuid) to authenticated;
grant execute on function public.mark_pet_passed(uuid, date, boolean) to authenticated;
