-- Owners can follow an admitted pet: why it's staying, since when, and today's medicine times
-- with a tick for each dose given. They get a phone message when it is admitted and when it can go home.
-- Owners never see staff names, notes or other pets.

create or replace function public.my_admissions()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'pet_id', p.id, 'pet_name', p.name, 'species', p.species,
    'reason', a.reason, 'admitted_at', a.admitted_at,
    'meds', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', m.name, 'dose', m.dose,
        'times', (select jsonb_agg(jsonb_build_object(
                    'time', to_char(t, 'HH24:MI'),
                    'given', exists (select 1 from public.admission_doses g
                                     where g.med_id = m.id and g.dose_time = t
                                       and g.dose_date = (now() at time zone coalesce(c.timezone, 'Asia/Manila'))::date))
                  order by t) from unnest(m.times) t)
      ) order by m.name)
      from public.admission_meds m where m.admission_id = a.id and m.is_active), '[]'::jsonb)
  ) order by a.admitted_at), '[]'::jsonb)
  from public.admissions a
  join public.pets p on p.id = a.pet_id
  join public.customers cu on cu.id = p.customer_id and cu.user_id = auth.uid()
  join public.clinics c on c.id = a.clinic_id
  where a.discharged_at is null;
$$;
revoke all on function public.my_admissions() from public, anon;
grant execute on function public.my_admissions() to authenticated;

-- Tell the owner when their pet is admitted, and when it is ready to go home.
create or replace function public.admission_tell_owner()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare v_pet public.pets;
begin
  select * into v_pet from public.pets where id = new.pet_id;
  if v_pet.customer_id is null then return new; end if;
  if tg_op = 'INSERT' then
    perform public.notify_customer(v_pet.customer_id,
      '🏥 ' || v_pet.name || ' is staying with us',
      'Admitted for: ' || new.reason || '. You can follow ' || v_pet.name || '’s medicine times in your account.',
      '/account/pets/' || v_pet.id);
  elsif old.discharged_at is null and new.discharged_at is not null then
    perform public.notify_customer(v_pet.customer_id,
      '🏡 ' || v_pet.name || ' is ready to go home',
      'Please come to the clinic to pick up ' || v_pet.name || '. The front desk will go through the care instructions with you.',
      '/account/pets/' || v_pet.id);
  end if;
  return new;
exception when others then
  raise warning 'Owner not told about admission: %', sqlerrm;
  return new;
end;
$$;
revoke all on function public.admission_tell_owner() from public, anon, authenticated;

drop trigger if exists admissions_tell_owner on public.admissions;
create trigger admissions_tell_owner after insert or update of discharged_at on public.admissions
  for each row execute function public.admission_tell_owner();
