-- Medicine alarms for admitted pets.
-- Every 5 minutes: when an admitted pet's dose comes due, and again if it is still not ticked
-- an hour later, staff who turned on phone alerts get a notification on their device.
-- (CN itself also chimes on screen; that part needs no database job.)

create table if not exists public.admission_alerts_sent (
  med_id     uuid not null references public.admission_meds (id) on delete cascade,
  dose_date  date not null,
  dose_time  time not null,
  kind       text not null check (kind in ('due', 'missed')),
  sent_at    timestamptz not null default now(),
  primary key (med_id, dose_date, dose_time, kind)
);
alter table public.admission_alerts_sent enable row level security;
revoke all on public.admission_alerts_sent from anon, authenticated;

create or replace function public.send_admission_dose_alerts()
returns int
language plpgsql security definer
set search_path = ''
as $$
declare
  r record;
  v_sent int := 0;
begin
  for r in
    with now_local as (
      select c.id as clinic_id, coalesce(c.timezone, 'Asia/Manila') as tz, (now() at time zone coalesce(c.timezone, 'Asia/Manila')) as ts
      from public.clinics c where c.status in ('setup', 'active')
    ), doses as (
      select m.id as med_id, m.name, m.dose, a.clinic_id, p.name as pet_name, d.day as dose_date, t as dose_time,
             (d.day + t) as at, n.ts
      from public.admission_meds m
      join public.admissions a on a.id = m.admission_id and a.discharged_at is null
      join public.pets p on p.id = a.pet_id
      join now_local n on n.clinic_id = a.clinic_id
      cross join lateral unnest(m.times) as dt(t)
      cross join lateral (values (n.ts::date), (n.ts::date - 1)) as d(day)
      where m.is_active
        and (d.day + t) >= (a.admitted_at at time zone n.tz) - interval '10 minutes'
        and not exists (select 1 from public.admission_doses g where g.med_id = m.id and g.dose_date = d.day and g.dose_time = t)
    )
    select x.*, k.kind from doses x
    cross join lateral (values ('due'), ('missed')) as k(kind)
    where (k.kind = 'due' and x.at > x.ts - interval '15 minutes' and x.at <= x.ts)
       or (k.kind = 'missed' and x.at > x.ts - interval '75 minutes' and x.at <= x.ts - interval '60 minutes')
  loop
    insert into public.admission_alerts_sent (med_id, dose_date, dose_time, kind)
    values (r.med_id, r.dose_date, r.dose_time, r.kind)
    on conflict do nothing;
    if found then
      -- Only staff who turned on phone alerts get one; everyone else sees the chime and banner in CN.
      insert into public.notifications (user_id, clinic_id, title, body, link)
      select mb.user_id, r.clinic_id,
             case when r.kind = 'due' then '💊 ' || r.pet_name || ': medicine due now'
                  else '⚠️ ' || r.pet_name || ': dose not ticked yet' end,
             r.name || coalesce(' · ' || r.dose, '') || ' (' || to_char(r.dose_date + r.dose_time, 'FMHH12:MI AM') || ')'
               || case when r.kind = 'missed' then ' was due an hour ago.' else '' end,
             '/clinic/admitted'
      from public.clinic_members mb
      where mb.clinic_id = r.clinic_id and mb.is_active
        and mb.role in ('owner', 'admin', 'veterinarian', 'assistant')
        and exists (select 1 from public.push_subscriptions s where s.user_id = mb.user_id);
      v_sent := v_sent + 1;
    end if;
  end loop;

  delete from public.admission_alerts_sent where dose_date < current_date - 7;
  return v_sent;
end;
$$;

revoke all on function public.send_admission_dose_alerts() from public, anon, authenticated;

do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'cn-dose-alarms';
  perform cron.schedule('cn-dose-alarms', '*/5 * * * *', 'select public.send_admission_dose_alerts()');
exception when others then
  raise notice 'Dose alarm job not scheduled (%).', sqlerrm;
end;
$$;
