-- Vaccination record that pet owners can download from the clinic website.
-- Owners cannot read staff licence numbers directly, so this returns each
-- vaccination together with the name and PRC licence no. of the vet who gave it.
-- Safe to run more than once.

create or replace function public.owner_vaccine_record(p_pet_id uuid)
returns table (
  id uuid, vaccine text, kind text, given_on date, next_due date, batch_no text,
  vet_name text, vet_license text
)
language sql stable security definer
set search_path = ''
as $$
  select v.id, v.vaccine, v.kind, v.given_on, v.next_due, v.batch_no,
         pr.full_name, m.license_no
  from public.vaccinations v
  left join public.profiles pr on pr.id = v.given_by
  left join public.clinic_members m on m.clinic_id = v.clinic_id and m.user_id = v.given_by
  where v.pet_id = p_pet_id
    and (public.is_my_pet(p_pet_id) or public.is_clinic_member(v.clinic_id))
  order by v.given_on desc, v.created_at desc;
$$;

revoke all on function public.owner_vaccine_record(uuid) from public, anon;
grant execute on function public.owner_vaccine_record(uuid) to authenticated;
