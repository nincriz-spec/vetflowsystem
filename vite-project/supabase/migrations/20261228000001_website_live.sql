-- Website live touches: today's queue, pet of the week, and the rating badge.
-- Everything here is readable without signing in, so it returns counts and words the clinic chose to show:
-- never owner names, phone numbers or which pets are waiting.

-- Owners choose whether their comment may appear on the website.
alter table public.visit_ratings add column if not exists share_ok boolean not null default false;
-- Staff can hide a shared comment from the website (the stars still count).
alter table public.visit_ratings add column if not exists hidden boolean not null default false;
grant update (hidden) on public.visit_ratings to authenticated;
drop policy if exists "visit_ratings: staff hide" on public.visit_ratings;
create policy "visit_ratings: staff hide" on public.visit_ratings for update to authenticated
  using (public.can_manage_bookings(clinic_id)) with check (public.can_manage_bookings(clinic_id));

drop function if exists public.rate_visit(uuid, int, text);
create or replace function public.rate_visit(p_consultation_id uuid, p_stars int, p_comment text default null, p_share boolean default false)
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
  insert into public.visit_ratings (clinic_id, pet_id, consultation_id, stars, comment, share_ok)
  values (c.clinic_id, c.pet_id, c.id, p_stars, nullif(trim(coalesce(p_comment, '')), ''), coalesce(p_share, false))
  on conflict (consultation_id) do update
    set stars = excluded.stars, comment = excluded.comment, share_ok = excluded.share_ok, created_at = now();
end;
$$;
revoke all on function public.rate_visit(uuid, int, text, boolean) from public, anon;
grant execute on function public.rate_visit(uuid, int, text, boolean) to authenticated;

-- Today at the clinic: how many are waiting, roughly how long, and the pet of the week.
create or replace function public.public_clinic_live(p_slug text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with c as (
    select * from public.clinics where slug = p_slug and status in ('setup', 'active')
  ), today as (
    select (now() at time zone c.timezone)::date as d from c
  ), recent as (
    -- Typical minutes per patient over the last 14 days (called to done), between 5 and 60.
    select percentile_cont(0.5) within group (order by extract(epoch from (q.done_at - q.called_at)) / 60) as mins
    from public.clinic_queue q, c
    where q.clinic_id = c.id and q.status = 'done' and q.called_at is not null and q.done_at > q.called_at
      and q.queue_date >= (select d from today) - 14
  )
  select jsonb_build_object(
    'waiting', (select count(*) from public.clinic_queue q, today where q.clinic_id = c.id and q.queue_date = today.d and q.status = 'waiting'),
    'serving', (select count(*) from public.clinic_queue q, today where q.clinic_id = c.id and q.queue_date = today.d and q.status = 'serving'),
    'minutes_each', (select case when mins is null then null else greatest(5, least(60, round(mins)))::int end from recent),
    'self_join', c.queue_self_join,
    'work_start', to_char(c.work_start, 'HH24:MI'),
    'work_end', to_char(c.work_end, 'HH24:MI'),
    'closed_today', exists (select 1 from public.clinic_closures x, today where x.clinic_id = c.id and x.day = today.d),
    'spotlight', case when c.tv_spotlight_name is null then null else jsonb_build_object(
      'name', c.tv_spotlight_name, 'species', c.tv_spotlight_species, 'message', c.tv_spotlight_message) end
  )
  from c;
$$;

-- The rating badge: the average of every rating, plus recent comments owners agreed to share.
-- Shown only once there are at least 5 ratings, so one early visit never sets the score.
create or replace function public.public_ratings(p_slug text)
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with c as (select id from public.clinics where slug = p_slug and status in ('setup', 'active')),
  r as (select v.* from public.visit_ratings v, c where v.clinic_id = c.id)
  select case when (select count(*) from r) < 5 then jsonb_build_object('count', (select count(*) from r))
  else jsonb_build_object(
    'count', (select count(*) from r),
    'average', (select round(avg(stars)::numeric, 1) from r),
    'comments', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('stars', r.stars, 'comment', r.comment, 'pet', p.name, 'species', p.species) as x
        from r join public.pets p on p.id = r.pet_id
        where r.share_ok and not r.hidden and r.comment is not null and r.stars >= 4
        order by r.created_at desc limit 6) s), '[]'::jsonb)
  ) end;
$$;

revoke all on function public.public_clinic_live(text) from public;
revoke all on function public.public_ratings(text) from public;
grant execute on function public.public_clinic_live(text) to anon, authenticated;
grant execute on function public.public_ratings(text) to anon, authenticated;
