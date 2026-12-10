-- =====================================================================
-- Video consultations: an appointment type can be "online", and an
-- appointment can carry a video call link (Google Meet, Zoom, Jitsi…).
-- Staff add the link; the pet owner gets a notification and a
-- "Join video call" button in their account. VETFLOW does not run the
-- call itself. Safe to run more than once.
-- =====================================================================

alter table public.appointment_types
  add column if not exists is_online boolean not null default false;

alter table public.appointments
  add column if not exists video_link text
  check (video_link is null or (video_link ~ '^https://[^[:space:]]+$' and length(video_link) <= 500));

grant insert (is_online) on public.appointment_types to authenticated;
grant update (is_online) on public.appointment_types to authenticated;

-- Every clinic gets an "Online consultation" service (clinics can rename,
-- re-price or switch it off in Services).
insert into public.appointment_types (clinic_id, name, description, duration_minutes, price, position, is_online)
select c.id, 'Online consultation', 'Video call with a vet for follow-ups, rechecks and advice.', 20, 400, 7, true
from public.clinics c
where not exists (select 1 from public.appointment_types t where t.clinic_id = c.id and t.is_online);

create or replace function public.seed_appointment_types(p_clinic_id uuid)
returns void
language sql security definer
set search_path = ''
as $$
  insert into public.appointment_types (clinic_id, name, description, duration_minutes, price, position, is_online)
  values
    (p_clinic_id, 'Consultation', 'Physical exam, history and a treatment plan.', 30, 500, 1, false),
    (p_clinic_id, 'Vaccination', 'Core vaccines with a record card.', 20, 800, 2, false),
    (p_clinic_id, 'Anti-rabies vaccine', 'Yearly rabies shot with certificate.', 15, 350, 3, false),
    (p_clinic_id, 'Deworming', 'Oral or topical, dosed by weight.', 15, 250, 4, false),
    (p_clinic_id, 'Laboratory tests', 'Blood count and chemistry.', 30, 900, 5, false),
    (p_clinic_id, 'Grooming', 'Bath, trim, nails and ears.', 60, 650, 6, false),
    (p_clinic_id, 'Online consultation', 'Video call with a vet for follow-ups, rechecks and advice.', 20, 400, 7, true);
$$;
revoke all on function public.seed_appointment_types(uuid) from public, anon, authenticated;

-- Add, change or remove the video link of an open appointment.
create or replace function public.set_appointment_video(p_appointment_id uuid, p_link text)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  a      public.appointments;
  v_link text := nullif(trim(p_link), '');
  v_pet  text;
begin
  select * into a from public.appointments where id = p_appointment_id for update;
  if a.id is null then raise exception 'Appointment not found'; end if;
  perform public.require_booking_staff(a.clinic_id);
  if a.status not in ('requested', 'confirmed') then raise exception 'This appointment is already closed'; end if;
  if v_link is not null and (v_link !~ '^https://[^[:space:]]+$' or length(v_link) > 500) then
    raise exception 'Paste the full meeting link, starting with https://';
  end if;
  if v_link is not distinct from a.video_link then return; end if;

  update public.appointments set video_link = v_link, updated_at = now() where id = a.id;

  if v_link is not null and a.status = 'confirmed' then
    select name into v_pet from public.pets where id = a.pet_id;
    perform public.notify_customer(a.customer_id,
      'Video call link for ' || v_pet || '’s online consultation',
      'Join from your account at ' || to_char(a.start_at at time zone coalesce(
        (select timezone from public.clinics where id = a.clinic_id), 'Asia/Manila'), 'FMDay, FMMonth FMDD, FMHH12:MI am') || '.',
      'appointments');
  end if;
  perform public.log_event(a.clinic_id, case when v_link is null then 'appointment.video_removed' else 'appointment.video_set' end,
                           'appointment', a.id::text);
end;
$$;

revoke all on function public.set_appointment_video(uuid, text) from public, anon;
grant execute on function public.set_appointment_video(uuid, text) to authenticated;
