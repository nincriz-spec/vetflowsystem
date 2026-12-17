-- Owner extras: rate your visit, invite a friend, grooming before & after photos.

-- =====================================================================
-- Rate your visit
-- =====================================================================
create table if not exists public.visit_ratings (
  id               uuid primary key default gen_random_uuid(),
  clinic_id        uuid not null references public.clinics (id) on delete cascade,
  pet_id           uuid not null,
  consultation_id  uuid not null unique references public.consultations (id) on delete cascade,
  stars            int not null check (stars between 1 and 5),
  comment          text check (comment is null or length(comment) <= 500),
  created_at       timestamptz not null default now(),
  foreign key (pet_id, clinic_id) references public.pets (id, clinic_id) on delete cascade
);
alter table public.visit_ratings enable row level security;
create policy "visit_ratings: staff read" on public.visit_ratings for select to authenticated using (public.is_clinic_member(clinic_id));
create policy "visit_ratings: owner reads own" on public.visit_ratings for select to authenticated
  using (exists (select 1 from public.pets p where p.id = pet_id and public.is_my_customer_record(p.customer_id)));
revoke all on public.visit_ratings from anon, authenticated;
grant select on public.visit_ratings to authenticated;

create or replace function public.rate_visit(p_consultation_id uuid, p_stars int, p_comment text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare c public.consultations; v_pet public.pets;
begin
  select * into c from public.consultations where id = p_consultation_id;
  select * into v_pet from public.pets where id = c.pet_id;
  if c.id is null or not public.is_my_customer_record(v_pet.customer_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if c.status <> 'final' then raise exception 'You can rate the visit once the vet has finished the record.'; end if;
  if p_stars not between 1 and 5 then raise exception 'Choose 1 to 5 stars.'; end if;
  insert into public.visit_ratings (clinic_id, pet_id, consultation_id, stars, comment)
  values (c.clinic_id, c.pet_id, c.id, p_stars, nullif(trim(coalesce(p_comment, '')), ''))
  on conflict (consultation_id) do update set stars = excluded.stars, comment = excluded.comment, created_at = now();
end;
$$;

-- =====================================================================
-- Invite a friend
-- =====================================================================
alter table public.customers add column if not exists referral_code text unique check (referral_code is null or referral_code ~ '^[A-Z0-9]{6}$');

create table if not exists public.referrals (
  id               uuid primary key default gen_random_uuid(),
  clinic_id        uuid not null references public.clinics (id) on delete cascade,
  referrer_id      uuid not null references public.customers (id) on delete cascade,
  referred_id      uuid not null unique references public.customers (id) on delete cascade,
  reward_used_at   timestamptz,
  created_at       timestamptz not null default now(),
  check (referrer_id <> referred_id)
);
alter table public.referrals enable row level security;
create policy "referrals: staff read" on public.referrals for select to authenticated using (public.is_clinic_member(clinic_id));
create policy "referrals: owner reads own" on public.referrals for select to authenticated
  using (public.is_my_customer_record(referrer_id) or public.is_my_customer_record(referred_id));
revoke all on public.referrals from anon, authenticated;
grant select on public.referrals to authenticated;

-- The signed-in owner's invite code for this clinic (made on first use).
create or replace function public.my_referral_code(p_slug text)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare v_clinic uuid; v_cust public.customers; v_code text; v_try int := 0;
begin
  select id into v_clinic from public.clinics where slug = p_slug;
  select * into v_cust from public.customers where clinic_id = v_clinic and user_id = auth.uid();
  if v_cust.id is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  if v_cust.referral_code is not null then return v_cust.referral_code; end if;
  loop
    v_code := upper(substr(md5(gen_random_uuid()::text), 1, 6));
    begin
      update public.customers set referral_code = v_code where id = v_cust.id;
      return v_code;
    exception when unique_violation then
      v_try := v_try + 1; if v_try > 5 then raise; end if;
    end;
  end loop;
end;
$$;

-- A newly joined owner records who invited them (once, within 14 days of joining).
create or replace function public.claim_referral(p_slug text, p_code text)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare v_clinic uuid; v_me public.customers; v_ref public.customers;
begin
  select id into v_clinic from public.clinics where slug = p_slug;
  select * into v_me from public.customers where clinic_id = v_clinic and user_id = auth.uid();
  if v_me.id is null then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into v_ref from public.customers where clinic_id = v_clinic and referral_code = upper(trim(p_code));
  if v_ref.id is null or v_ref.id = v_me.id then return null; end if;
  if v_me.created_at < now() - interval '14 days' then return null; end if;
  insert into public.referrals (clinic_id, referrer_id, referred_id) values (v_clinic, v_ref.id, v_me.id)
  on conflict (referred_id) do nothing;
  return v_ref.full_name;
end;
$$;

-- Staff mark the reward as given.
create or replace function public.use_referral_reward(p_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare r public.referrals;
begin
  select * into r from public.referrals where id = p_id;
  if r.id is null or not public.can_manage_bookings(r.clinic_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  update public.referrals set reward_used_at = coalesce(reward_used_at, now()) where id = p_id;
end;
$$;

-- =====================================================================
-- Grooming before & after photos
-- =====================================================================
create table if not exists public.grooming_photos (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null references public.clinics (id) on delete cascade,
  pet_id       uuid not null,
  before_path  text not null check (length(before_path) <= 300),
  after_path   text not null check (length(after_path) <= 300),
  taken_on     date not null,
  note         text check (note is null or length(note) <= 200),
  created_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  foreign key (pet_id, clinic_id) references public.pets (id, clinic_id) on delete cascade
);
alter table public.grooming_photos enable row level security;
create policy "grooming_photos: staff" on public.grooming_photos for all to authenticated
  using (public.is_clinic_member(clinic_id)) with check (public.is_clinic_member(clinic_id));
create policy "grooming_photos: owner reads own" on public.grooming_photos for select to authenticated
  using (exists (select 1 from public.pets p where p.id = pet_id and public.is_my_customer_record(p.customer_id)));
revoke all on public.grooming_photos from anon, authenticated;
grant select on public.grooming_photos to authenticated;
grant insert (clinic_id, pet_id, before_path, after_path, taken_on, note), delete on public.grooming_photos to authenticated;

-- Any staff member (groomers too) may upload grooming photos: <clinic>/<pet>/grooming/<file>
drop policy if exists "clinic-files: staff upload grooming" on storage.objects;
create policy "clinic-files: staff upload grooming" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'clinic-files'
    and (storage.foldername(name))[3] = 'grooming'
    and public.is_clinic_member(((storage.foldername(name))[1])::uuid)
    and exists (select 1 from public.pets p where p.id = ((storage.foldername(objects.name))[2])::uuid
                and p.clinic_id = ((storage.foldername(objects.name))[1])::uuid)
  );

revoke all on function public.rate_visit(uuid, int, text) from public, anon;
revoke all on function public.my_referral_code(text) from public, anon;
revoke all on function public.claim_referral(text, text) from public, anon;
revoke all on function public.use_referral_reward(uuid) from public, anon;
grant execute on function public.rate_visit(uuid, int, text) to authenticated;
grant execute on function public.my_referral_code(text) to authenticated;
grant execute on function public.claim_referral(text, text) to authenticated;
grant execute on function public.use_referral_reward(uuid) to authenticated;
