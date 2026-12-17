-- Health record timeline: every event in a pet's life at the clinic, newest first, with who did it.
--   Visits, vaccines, deworming, flea and tick treatment, lab tests, medicines started,
--   admitted / discharged, boarding and grooming.
-- Staff of the pet's clinic see everything; the pet's owner sees the same timeline,
-- except visit records the vet hasn't finished yet. Times are in the clinic's time zone.

drop function if exists public.my_pet_stays(uuid);

-- "Dr. Wilson" for veterinarians, the plain name for other staff.
create or replace function public.record_by(p_user uuid, p_clinic uuid)
returns text
language sql stable security definer
set search_path = ''
as $$
  select case
    when m.role = 'veterinarian' and pr.full_name !~* '^dr\.?\s' then 'Dr. ' || pr.full_name
    else pr.full_name end
  from public.profiles pr
  left join public.clinic_members m on m.user_id = pr.id and m.clinic_id = p_clinic
  where pr.id = p_user;
$$;
revoke all on function public.record_by(uuid, uuid) from public, anon, authenticated;

create or replace function public.pet_health_record(p_pet_id uuid)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_pet public.pets;
  v_staff boolean;
  v_tz text;
begin
  select * into v_pet from public.pets where id = p_pet_id;
  if v_pet.id is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  v_staff := public.is_clinic_member(v_pet.clinic_id);
  if not v_staff and not public.is_my_pet(p_pet_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  select coalesce(timezone, 'Asia/Manila') into v_tz from public.clinics where id = v_pet.clinic_id;

  return coalesce((
    select jsonb_agg(to_jsonb(e) order by e.sort_at desc, e.kind)
    from (
      -- Consultations (owners see finished ones only)
      select 'visit' as kind, c.id::text as ref,
             c.visit_date as day,
             case when (coalesce(c.finalised_at, c.created_at) at time zone v_tz)::date = c.visit_date
                  then to_char(coalesce(c.finalised_at, c.created_at) at time zone v_tz, 'HH24:MI') end as time,
             'Consultation' || coalesce(': ' || nullif(c.reason, ''), '') as title,
             nullif(c.diagnosis, '') as detail,
             public.record_by(coalesce(c.finalised_by, c.vet_id), c.clinic_id) as by,
             case when c.status = 'final' then null else 'Draft' end as note,
             (c.visit_date + coalesce((coalesce(c.finalised_at, c.created_at) at time zone v_tz)::time, '00:00')) as sort_at
      from public.consultations c
      where c.pet_id = p_pet_id and (v_staff or c.status = 'final')
      union all
      -- Vaccines, deworming, flea and tick
      select v.kind, v.id::text, v.given_on,
             case when (v.created_at at time zone v_tz)::date = v.given_on then to_char(v.created_at at time zone v_tz, 'HH24:MI') end,
             case v.kind when 'deworming' then 'Deworming' when 'flea_tick' then 'Flea and tick treatment' else 'Vaccination' end || ': ' || v.vaccine,
             case when v.next_due is not null then 'Next due ' || to_char(v.next_due, 'FMMon FMDD, YYYY') end,
             public.record_by(v.given_by, v.clinic_id), null,
             (v.given_on + case when (v.created_at at time zone v_tz)::date = v.given_on then (v.created_at at time zone v_tz)::time else '00:00' end)
      from public.vaccinations v where v.pet_id = p_pet_id
      union all
      -- Laboratory tests
      select 'lab', l.id::text, l.taken_on,
             case when (l.created_at at time zone v_tz)::date = l.taken_on then to_char(l.created_at at time zone v_tz, 'HH24:MI') end,
             'Laboratory test: ' || l.test_name,
             left(nullif(l.result, ''), 160),
             public.record_by(l.recorded_by, l.clinic_id), null,
             (l.taken_on + case when (l.created_at at time zone v_tz)::date = l.taken_on then (l.created_at at time zone v_tz)::time else '00:00' end)
      from public.lab_results l where l.pet_id = p_pet_id
      union all
      -- Medicines prescribed
      select 'medicine', pm.id::text, pm.start_date,
             case when (pm.created_at at time zone v_tz)::date = pm.start_date then to_char(pm.created_at at time zone v_tz, 'HH24:MI') end,
             'Medicine started: ' || pm.name || ' (' || pm.dose || ')',
             case when pm.end_date is not null then 'Until ' || to_char(pm.end_date, 'FMMon FMDD, YYYY') else 'Ongoing' end,
             public.record_by(pm.prescribed_by, pm.clinic_id), null,
             (pm.start_date + case when (pm.created_at at time zone v_tz)::date = pm.start_date then (pm.created_at at time zone v_tz)::time else '00:00' end)
      from public.pet_medications pm where pm.pet_id = p_pet_id
      union all
      -- Admitted
      select 'admitted', a.id::text, (a.admitted_at at time zone v_tz)::date, to_char(a.admitted_at at time zone v_tz, 'HH24:MI'),
             'Admitted: ' || a.reason,
             (select string_agg(m.name || coalesce(' ' || m.dose, '') || ' · ' ||
                       (select case when count(*) = 1 then '1 dose given' else count(*) || ' doses given' end from public.admission_doses g where g.med_id = m.id), '; ' order by m.name)
              from public.admission_meds m where m.admission_id = a.id),
             public.record_by(a.created_by, a.clinic_id),
             case when a.discharged_at is null then 'Staying now' end,
             (a.admitted_at at time zone v_tz)
      from public.admissions a where a.pet_id = p_pet_id
      union all
      -- Discharged
      select 'discharged', a.id::text, (a.discharged_at at time zone v_tz)::date, to_char(a.discharged_at at time zone v_tz, 'HH24:MI'),
             'Discharged',
             'After ' || greatest(1, ((a.discharged_at at time zone v_tz)::date - (a.admitted_at at time zone v_tz)::date)) || ' '
               || case when ((a.discharged_at at time zone v_tz)::date - (a.admitted_at at time zone v_tz)::date) > 1 then 'nights' else 'night' end
               || ' · ' || a.reason,
             null, null,
             (a.discharged_at at time zone v_tz)
      from public.admissions a where a.pet_id = p_pet_id and a.discharged_at is not null
      union all
      -- Boarding and grooming
      select b.kind, b.id::text, b.check_in, null,
             case b.kind when 'grooming' then 'Grooming' else 'Boarding' end || ' · kennel ' || b.kennel,
             case when b.check_out > b.check_in then 'Until ' || to_char(b.check_out, 'FMMon FMDD, YYYY') end,
             public.record_by(b.created_by, b.clinic_id), null,
             (b.check_in + time '00:00')
      from public.boarding_stays b where b.pet_id = p_pet_id
    ) e
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.pet_health_record(uuid) from public, anon;
grant execute on function public.pet_health_record(uuid) to authenticated;
