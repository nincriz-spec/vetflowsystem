-- =====================================================================
-- VETFLOW · Reminders
--
-- One list for the front desk of who needs reminding:
--   vaccine     a vaccination or deworming due (or overdue)
--   followup    a follow-up the vet asked for that isn't booked yet
--   appointment a confirmed appointment today or tomorrow
-- Staff call or text the client and mark it done, or send the reminder
-- to the client's account on the clinic website. Email comes later.
--
-- Run once, after 20261209000001_records_billing.sql.
-- =====================================================================

create table public.reminder_actions (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null references public.clinics (id) on delete cascade,
  kind         text not null check (kind in ('vaccine', 'followup', 'appointment')),
  source_id    uuid not null,
  action       text not null check (action in ('contacted', 'notified', 'dismissed')),
  method       text check (method is null or method in ('call', 'sms', 'messenger', 'email', 'in_person', 'website')),
  note         text check (note is null or length(note) <= 300),
  created_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);
create index reminder_actions_source_idx on public.reminder_actions (clinic_id, kind, source_id, created_at desc);

-- ---------------------------------------------------------------------
-- What's due. p_days: how far ahead to look (overdue items always show).
-- ---------------------------------------------------------------------
create function public.clinic_reminders_due(p_clinic_id uuid, p_days int default 14)
returns table (
  kind text, source_id uuid, due_date date, title text,
  pet_id uuid, pet_name text, customer_id uuid, customer_name text,
  phone text, email text, has_account boolean,
  last_action text, last_method text, last_action_at timestamptz
)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_today date;
begin
  if not public.is_clinic_member(p_clinic_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  v_today := public.clinic_now_date(p_clinic_id);

  return query
  with items as (
    -- Latest record per pet and vaccine whose next dose is due
    select 'vaccine'::text as kind, v.id as source_id, v.next_due as due_date,
           (case v.kind when 'deworming' then 'Deworming: ' when 'flea_tick' then 'Flea and tick: ' else 'Vaccine: ' end) || v.vaccine as title,
           v.pet_id
    from public.vaccinations v
    where v.clinic_id = p_clinic_id and v.next_due is not null
      and v.next_due <= v_today + p_days and v.next_due >= v_today - 180
      and not exists (select 1 from public.vaccinations w
                      where w.pet_id = v.pet_id and lower(w.vaccine) = lower(v.vaccine) and w.given_on > v.given_on)
    union all
    -- Follow-ups the vet asked for, with no visit booked or held since
    select 'followup', c.id, c.follow_up_date,
           'Follow-up' || coalesce(': ' || c.follow_up_note, coalesce(' for ' || c.reason, '')), c.pet_id
    from public.consultations c
    where c.clinic_id = p_clinic_id and c.status = 'final' and c.follow_up_date is not null
      and c.follow_up_date <= v_today + p_days and c.follow_up_date >= v_today - 60
      and not exists (select 1 from public.appointments a
                      where a.pet_id = c.pet_id and a.status in ('requested', 'confirmed', 'completed')
                        and coalesce((a.start_at at time zone coalesce((select timezone from public.clinics where id = p_clinic_id), 'Asia/Manila'))::date,
                                     a.requested_date) >= c.follow_up_date - 7)
      and not exists (select 1 from public.consultations n
                      where n.pet_id = c.pet_id and n.id <> c.id and n.visit_date >= c.follow_up_date - 7)
    union all
    -- Confirmed appointments today and tomorrow
    select 'appointment', a.id,
           (a.start_at at time zone coalesce((select timezone from public.clinics where id = p_clinic_id), 'Asia/Manila'))::date,
           coalesce(t.name, 'Appointment') || ' at ' || public.clinic_time_label(p_clinic_id, a.start_at), a.pet_id
    from public.appointments a
    left join public.appointment_types t on t.id = a.appointment_type_id
    where a.clinic_id = p_clinic_id and a.status = 'confirmed'
      and (a.start_at at time zone coalesce((select timezone from public.clinics where id = p_clinic_id), 'Asia/Manila'))::date
          between v_today and v_today + 1
  )
  select i.kind, i.source_id, i.due_date, i.title,
         p.id, p.name, cu.id, cu.full_name, cu.phone, cu.email, cu.user_id is not null,
         la.action, la.method, la.created_at
  from items i
  join public.pets p on p.id = i.pet_id and p.is_active
  join public.customers cu on cu.id = p.customer_id
  left join lateral (
    select ra.action, ra.method, ra.created_at from public.reminder_actions ra
    where ra.clinic_id = p_clinic_id and ra.kind = i.kind and ra.source_id = i.source_id
    order by ra.created_at desc limit 1
  ) la on true
  where la.action is distinct from 'dismissed'
  order by i.due_date, cu.full_name, p.name;
end;
$$;

-- ---------------------------------------------------------------------
-- Record what the front desk did, or send the reminder to the client's
-- account on the clinic website.
-- ---------------------------------------------------------------------
create function public.reminder_source_pet(p_clinic_id uuid, p_kind text, p_source_id uuid)
returns uuid
language sql stable security definer
set search_path = ''
as $$
  select case p_kind
    when 'vaccine'     then (select pet_id from public.vaccinations  where id = p_source_id and clinic_id = p_clinic_id)
    when 'followup'    then (select pet_id from public.consultations where id = p_source_id and clinic_id = p_clinic_id)
    when 'appointment' then (select pet_id from public.appointments  where id = p_source_id and clinic_id = p_clinic_id)
  end;
$$;

create function public.log_reminder_action(
  p_clinic_id uuid, p_kind text, p_source_id uuid, p_action text, p_method text default null, p_note text default null
)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_clinic_member(p_clinic_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_action not in ('contacted', 'dismissed') then raise exception 'Unknown action'; end if;
  if public.reminder_source_pet(p_clinic_id, p_kind, p_source_id) is null then raise exception 'Reminder not found'; end if;
  insert into public.reminder_actions (clinic_id, kind, source_id, action, method, note)
  values (p_clinic_id, p_kind, p_source_id, p_action, p_method, nullif(trim(p_note), ''));
end;
$$;

create function public.send_reminder(p_clinic_id uuid, p_kind text, p_source_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_pet   public.pets;
  v_cust  public.customers;
  v_title text;
  v_body  text;
  v_link  text;
  v_vax   public.vaccinations;
  v_con   public.consultations;
  v_app   public.appointments;
begin
  if not public.is_clinic_member(p_clinic_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into v_pet from public.pets where id = public.reminder_source_pet(p_clinic_id, p_kind, p_source_id);
  if v_pet.id is null then raise exception 'Reminder not found'; end if;
  select * into v_cust from public.customers where id = v_pet.customer_id;
  if v_cust.user_id is null then raise exception 'This client has no account on your website yet. Call or text them instead.'; end if;

  if p_kind = 'vaccine' then
    select * into v_vax from public.vaccinations where id = p_source_id;
    v_title := v_pet.name || ': ' || v_vax.vaccine || ' due ' || to_char(v_vax.next_due, 'FMMon FMDD');
    v_body  := 'Book a visit so ' || v_pet.name || ' stays protected.';
    v_link  := '/account/book?pet=' || v_pet.id;
  elsif p_kind = 'followup' then
    select * into v_con from public.consultations where id = p_source_id;
    v_title := v_pet.name || ': follow-up visit due ' || to_char(v_con.follow_up_date, 'FMMon FMDD');
    v_body  := coalesce(v_con.follow_up_note || '. ', '') || 'Book a time that suits you.';
    v_link  := '/account/book?pet=' || v_pet.id;
  else
    select * into v_app from public.appointments where id = p_source_id;
    v_title := 'Reminder: ' || v_pet.name || '’s appointment';
    v_body  := public.clinic_time_label(p_clinic_id, v_app.start_at) || '. See you soon!';
    v_link  := '/account/appointments';
  end if;

  perform public.notify_customer(v_cust.id, v_title, v_body, v_link);
  insert into public.reminder_actions (clinic_id, kind, source_id, action, method)
  values (p_clinic_id, p_kind, p_source_id, 'notified', 'website');
end;
$$;

-- ---------------------------------------------------------------------
-- Security
-- ---------------------------------------------------------------------
alter table public.reminder_actions enable row level security;
create policy "reminder_actions: staff read" on public.reminder_actions
  for select to authenticated using (public.is_clinic_member(clinic_id));

revoke all on public.reminder_actions from anon, authenticated;
grant select on public.reminder_actions to authenticated;

revoke execute on all functions in schema public from public, anon;
revoke execute on function public.reminder_source_pet(uuid, text, uuid) from authenticated;
grant execute on function
  public.clinic_reminders_due(uuid, int),
  public.log_reminder_action(uuid, text, uuid, text, text, text),
  public.send_reminder(uuid, text, uuid)
  to authenticated;
grant execute on function public.public_clinic(text) to anon, authenticated;
grant execute on function public.submit_booking_request(text, text, text, text, text, text, text, text, date, time, text, boolean)
  to anon, authenticated;
