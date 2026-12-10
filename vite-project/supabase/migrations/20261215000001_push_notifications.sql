-- =====================================================================
-- Phone notifications for pet owners (clinic website)
--
-- * push_subscriptions: the phones and browsers where an owner turned
--   notifications on. Saved and removed only through two functions.
-- * Every new row in notifications (booking confirmed, visit summary,
--   invoice, receipt, reminder…) is sent to those phones by the send-push
--   Edge Function. A failed send never blocks the notification itself.
-- * Medicine reminders: every 5 minutes, owners get a notification when a
--   dose is due and has not been ticked off yet.
-- * notifications is added to Realtime, so an open website shows new
--   updates straight away (and beeps) even without push.
--
-- The address of the Edge Function and its secret are kept in
-- push_settings, which no app user can read. setup-push.sh fills it in.
-- Safe to run more than once.
-- =====================================================================

do $$
begin
  create extension if not exists pg_net with schema extensions;
exception when others then
  raise notice 'pg_net not available here (%). Push messages will not be sent.', sqlerrm;
end;
$$;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table if not exists public.push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  endpoint      text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh        text not null check (length(p256dh) between 40 and 200),
  auth          text not null check (length(auth) between 10 and 100),
  user_agent    text check (user_agent is null or length(user_agent) <= 300),
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

create table if not exists public.push_settings (
  id            boolean primary key default true check (id),
  function_url  text,
  hook_secret   text,
  enabled       boolean not null default true,
  updated_at    timestamptz not null default now()
);

-- Medicine reminders already sent (so each dose is announced once).
create table if not exists public.medication_reminders_sent (
  medication_id  uuid not null references public.pet_medications (id) on delete cascade,
  dose_date      date not null,
  dose_time      time not null,
  sent_at        timestamptz not null default now(),
  primary key (medication_id, dose_date, dose_time)
);

alter table public.push_subscriptions enable row level security;
alter table public.push_settings enable row level security;
alter table public.medication_reminders_sent enable row level security;

-- Owners may see their own devices (to show "on this phone: on").
drop policy if exists "push_subscriptions: own" on public.push_subscriptions;
create policy "push_subscriptions: own" on public.push_subscriptions
  for select to authenticated using (user_id = auth.uid());

revoke all on public.push_subscriptions, public.push_settings, public.medication_reminders_sent from anon, authenticated;
grant select (id, endpoint, created_at, last_used_at) on public.push_subscriptions to authenticated;
do $$ begin
  grant all on public.push_subscriptions to service_role;
exception when undefined_object then null; end $$;

-- ---------------------------------------------------------------------
-- Owner functions: save / remove this device
-- ---------------------------------------------------------------------
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Please sign in first'; end if;
  if p_endpoint is null or p_endpoint !~ '^https://' then raise exception 'This browser gave an invalid notification address'; end if;
  if (select count(*) from public.push_subscriptions where user_id = v_user and endpoint <> p_endpoint) >= 10 then
    -- Keep the list short: forget the device that was used least recently.
    delete from public.push_subscriptions
    where id = (select id from public.push_subscriptions where user_id = v_user
                order by coalesce(last_used_at, created_at) limit 1);
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (v_user, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, created_at = now();
end;
$$;

create or replace function public.delete_push_subscription(p_endpoint text)
returns void
language sql security definer
set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
$$;

-- "Send me a test": a notification to yourself, at most 5 in 10 minutes.
create or replace function public.send_test_notification()
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then raise exception 'Please sign in first'; end if;
  if (select count(*) from public.notifications
      where user_id = v_user and title = 'Notifications are working'
        and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'That’s enough tests for now. Please try again in a few minutes.';
  end if;
  insert into public.notifications (user_id, clinic_id, title, body, link)
  values (v_user, null, 'Notifications are working',
          'You’ll get updates about visits, records, invoices and medicines here.', '/account');
end;
$$;

-- ---------------------------------------------------------------------
-- Send each new notification to the owner's devices
-- ---------------------------------------------------------------------
create or replace function public.push_new_notification()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  st public.push_settings;
begin
  select * into st from public.push_settings where id;
  if st.function_url is null or st.hook_secret is null or not st.enabled then return new; end if;
  if not exists (select 1 from public.push_subscriptions where user_id = new.user_id) then return new; end if;

  perform net.http_post(
    url := st.function_url,
    body := jsonb_build_object('notification_id', new.id, 'user_id', new.user_id,
                               'title', new.title, 'body', new.body, 'link', new.link),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', st.hook_secret),
    timeout_milliseconds := 8000
  );
  return new;
exception when others then
  -- Never lose the notification because the phone message could not be queued.
  raise warning 'Push not queued: %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push after insert on public.notifications
  for each row execute function public.push_new_notification();

-- ---------------------------------------------------------------------
-- Medicine reminders
-- ---------------------------------------------------------------------
-- Announces doses due in the last 15 minutes (in each clinic's time zone)
-- that are not ticked off yet. Runs every 5 minutes; each dose once.
create or replace function public.send_medication_reminders()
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
      select c.id as clinic_id, (now() at time zone coalesce(c.timezone, 'Asia/Manila')) as ts
      from public.clinics c
      where c.status in ('setup', 'active')
    )
    select m.id as medication_id, m.name, m.dose, p.id as pet_id, p.name as pet_name,
           p.customer_id, d.day as dose_date, t as dose_time
    from public.pet_medications m
    join now_local n on n.clinic_id = m.clinic_id
    join public.pets p on p.id = m.pet_id
    join public.customers cu on cu.id = p.customer_id and cu.user_id is not null
    cross join lateral unnest(m.dose_times) as dt(t)
    cross join lateral (values (n.ts::date), (n.ts::date - 1)) as d(day)
    where m.is_active
      and d.day >= m.start_date and (m.end_date is null or d.day <= m.end_date)
      and (d.day + t) > n.ts - interval '15 minutes'
      and (d.day + t) <= n.ts
      and not exists (select 1 from public.medication_doses md
                      where md.medication_id = m.id and md.dose_date = d.day and md.dose_time = t)
      and not exists (select 1 from public.medication_reminders_sent s
                      where s.medication_id = m.id and s.dose_date = d.day and s.dose_time = t)
  loop
    insert into public.medication_reminders_sent (medication_id, dose_date, dose_time)
    values (r.medication_id, r.dose_date, r.dose_time)
    on conflict do nothing;
    if found then
      perform public.notify_customer(
        r.customer_id,
        'Time for ' || r.pet_name || '’s medicine',
        r.name || ' · ' || r.dose || ' (' || to_char(r.dose_date + r.dose_time, 'FMHH12:MI am') || ')',
        '/account/pets/' || r.pet_id);
      v_sent := v_sent + 1;
    end if;
  end loop;

  delete from public.medication_reminders_sent where dose_date < current_date - 7;
  return v_sent;
end;
$$;

-- ---------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
revoke all on function public.delete_push_subscription(text) from public, anon;
revoke all on function public.send_test_notification() from public, anon;
revoke all on function public.push_new_notification() from public, anon, authenticated;
revoke all on function public.send_medication_reminders() from public, anon, authenticated;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;
grant execute on function public.delete_push_subscription(text) to authenticated;
grant execute on function public.send_test_notification() to authenticated;

-- ---------------------------------------------------------------------
-- Realtime for an open website, and the 5-minute medicine job
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    alter publication supabase_realtime add table public.notifications;
  end if;
exception when others then
  raise notice 'Realtime not turned on for notifications (%).', sqlerrm;
end;
$$;

do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'vetflow-medicine-reminders';
  perform cron.schedule('vetflow-medicine-reminders', '*/5 * * * *', 'select public.send_medication_reminders()');
exception when others then
  raise notice 'Medicine reminder job not scheduled (%).', sqlerrm;
end;
$$;
