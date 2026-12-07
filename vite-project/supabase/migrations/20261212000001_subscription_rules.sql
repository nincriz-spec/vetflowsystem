-- =====================================================================
-- VETFLOW · Automatic subscription rules
--
--   • New signup: if the first invoice isn't paid by its due date (plus
--     the grace days you set), the subscription is cancelled. Paying it
--     activates the clinic.
--   • From N days before a due date (default 5), the clinic's owner and
--     admins see a payment notice in VETFLOW.
--   • An active clinic with an invoice unpaid past its due date (plus
--     grace) is paused automatically; paying unpauses it straight away.
--   • On the 1st of each month the month's invoices are created.
--
-- The rules run every night (pg_cron), whenever a clinic opens VETFLOW,
-- whenever you open your admin, and right after a payment is recorded.
-- Clinics you pause or cancel by hand are never changed automatically.
--
-- Run once, after 20261211000002_inventory_fix.sql.
-- =====================================================================

alter table public.platform_settings
  add column auto_rules           boolean not null default true,
  add column auto_invoices        boolean not null default true,
  add column reminder_days        int not null default 5 check (reminder_days between 0 and 30),
  add column pause_grace_days     int not null default 0 check (pause_grace_days between 0 and 30),
  add column cancel_grace_days    int not null default 0 check (cancel_grace_days between 0 and 60);

-- Why a clinic was paused or cancelled: 'unpaid' (by the rules) or null (by hand).
alter table public.subscriptions
  add column auto_reason  text check (auto_reason is null or auto_reason in ('unpaid')),
  add column auto_at      timestamptz;

-- ---------------------------------------------------------------------
-- The rules run as "the system" too (nightly job, after a payment).
-- A system run is marked in a table nobody can write to except these
-- functions, for the current transaction only.
-- ---------------------------------------------------------------------
create table public.system_runs (txid bigint primary key);
alter table public.system_runs enable row level security;
revoke all on public.system_runs from anon, authenticated;

create function public.in_system_run()
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.system_runs where txid = txid_current());
$$;

create function public.begin_system_run()
returns void
language sql security definer
set search_path = ''
as $$
  insert into public.system_runs values (txid_current()) on conflict do nothing;
$$;

create function public.end_system_run()
returns void
language sql security definer
set search_path = ''
as $$
  delete from public.system_runs where txid = txid_current();
$$;

create or replace function public.require_platform_admin()
returns void
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() and not public.in_system_run() then
    raise exception 'Only VETFLOW administrators can manage subscription billing'
      using errcode = '42501';
  end if;
end;
$$;

-- The audit log accepts entries written by the rules.
create or replace function public.log_event(
  p_clinic_id   uuid,
  p_action      text,
  p_entity_type text default null,
  p_entity_id   text default null,
  p_details     jsonb default '{}'::jsonb
)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if p_clinic_id is not null
     and not public.is_clinic_member(p_clinic_id)
     and not public.is_platform_admin()
     and not public.in_system_run() then
    raise exception 'Not allowed to log events for this clinic'
      using errcode = '42501';
  end if;

  insert into public.audit_logs (clinic_id, actor_id, action, entity_type, entity_id, details)
  values (p_clinic_id, auth.uid(), p_action, p_entity_type, p_entity_id, coalesce(p_details, '{}'::jsonb));
end;
$$;

-- Internal: write to the audit log without a signed-in person.
create function public.system_log(p_clinic_id uuid, p_action text, p_details jsonb default '{}'::jsonb)
returns void
language sql security definer
set search_path = ''
as $$
  insert into public.audit_logs (clinic_id, actor_id, action, entity_type, entity_id, details)
  values (p_clinic_id, auth.uid(), p_action, 'clinic', p_clinic_id::text, coalesce(p_details, '{}'::jsonb));
$$;

-- ---------------------------------------------------------------------
-- Apply the rules to one clinic. Returns what happened (or null).
-- ---------------------------------------------------------------------
create function public.apply_subscription_rules(p_clinic_id uuid)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  st        public.platform_settings;
  c         public.clinics;
  s         public.subscriptions;
  v_today   date := public.manila_today();
  v_overdue int;
  v_open    int;
  v_paid    int;
begin
  select * into st from public.platform_settings;
  if not st.auto_rules then return null; end if;
  select * into c from public.clinics where id = p_clinic_id for update;
  select * into s from public.subscriptions where clinic_id = p_clinic_id for update;
  if c.id is null or s.id is null then return null; end if;

  select count(*) filter (where b.balance > 0 and b.due_date + st.pause_grace_days < v_today),
         count(*) filter (where b.balance > 0),
         count(*) filter (where b.payment_status = 'paid')
    into v_overdue, v_open, v_paid
  from public.platform_invoice_balances b
  where b.clinic_id = p_clinic_id and b.status = 'issued';

  -- New signup, never started: cancel if the first invoice wasn't paid in time; activate once paid.
  if c.status = 'setup' and s.started_on is null then
    if exists (select 1 from public.platform_invoice_balances b
               where b.clinic_id = p_clinic_id and b.status = 'issued' and b.balance > 0
                 and b.due_date + st.cancel_grace_days < v_today) then
      update public.clinics set status = 'cancelled' where id = c.id;
      update public.subscriptions set status = 'cancelled', auto_reason = 'unpaid', auto_at = now() where id = s.id;
      perform public.system_log(c.id, 'clinic.auto_cancelled', jsonb_build_object('reason', 'First invoice not paid'));
      return 'cancelled';
    end if;
    if v_open = 0 and v_paid > 0 then
      update public.clinics set status = 'active' where id = c.id;
      update public.subscriptions set status = 'active', started_on = coalesce(started_on, v_today), auto_reason = null, auto_at = null where id = s.id;
      perform public.system_log(c.id, 'clinic.auto_activated', jsonb_build_object('reason', 'First invoice paid'));
      return 'activated';
    end if;
    return null;
  end if;

  -- Running clinic: pause when something is overdue …
  if c.status = 'active' and v_overdue > 0 then
    update public.clinics set status = 'suspended' where id = c.id;
    update public.subscriptions set status = 'suspended', auto_reason = 'unpaid', auto_at = now() where id = s.id;
    perform public.system_log(c.id, 'clinic.auto_paused', jsonb_build_object('reason', 'Invoice unpaid past due date', 'overdue_invoices', v_overdue));
    return 'paused';
  end if;

  -- … and unpause once nothing is overdue (only clinics the rules paused).
  if c.status = 'suspended' and s.auto_reason = 'unpaid' and v_overdue = 0 then
    update public.clinics set status = 'active' where id = c.id;
    update public.subscriptions set status = 'active', auto_reason = null, auto_at = null where id = s.id;
    perform public.system_log(c.id, 'clinic.auto_resumed', jsonb_build_object('reason', 'Payment received'));
    return 'resumed';
  end if;

  return null;
end;
$$;

-- ---------------------------------------------------------------------
-- Run everything: monthly invoices on the 1st, then the rules for every
-- clinic. Called nightly by pg_cron, and by your admin when it opens.
-- ---------------------------------------------------------------------
create function public.run_subscription_rules()
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  st       public.platform_settings;
  r        record;
  v_res    text;
  v_made   int := 0;
  v_out    jsonb := '{}'::jsonb;
begin
  -- Your admin account, or the database itself (nightly job). Never a clinic.
  if auth.uid() is not null and not public.is_platform_admin() then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into st from public.platform_settings;
  perform public.begin_system_run();

  if st.auto_invoices then
    v_made := public.generate_subscription_invoices(public.manila_today());
  end if;

  for r in select c.id from public.clinics c join public.subscriptions s on s.clinic_id = c.id
           where c.status <> 'cancelled' loop
    v_res := public.apply_subscription_rules(r.id);
    if v_res is not null then v_out := v_out || jsonb_build_object(v_res, coalesce((v_out->>v_res)::int, 0) + 1); end if;
  end loop;

  perform public.end_system_run();
  return v_out || jsonb_build_object('invoices_created', v_made);
end;
$$;

-- A clinic checks itself when someone opens VETFLOW (works even without the nightly job).
create function public.check_my_clinic_billing(p_clinic_id uuid)
returns text
language plpgsql security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.clinic_members m where m.clinic_id = p_clinic_id and m.user_id = auth.uid() and m.is_active) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return public.apply_subscription_rules(p_clinic_id);
end;
$$;

-- What the clinic should be told about its VETFLOW payments.
create function public.my_billing_notice(p_clinic_id uuid)
returns table (kind text, amount numeric, due_date date, days int, invoice_id uuid, invoice_number text, pay_instructions text)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  st      public.platform_settings;
  v_today date := public.manila_today();
begin
  if not exists (select 1 from public.clinic_members m where m.clinic_id = p_clinic_id and m.user_id = auth.uid() and m.is_active) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  select * into st from public.platform_settings;
  return query
  select case when b.due_date < v_today then 'overdue' else 'due' end,
         b.balance, b.due_date, (b.due_date - v_today)::int, b.id, b.number,
         case when public.manages_clinic_billing(p_clinic_id) then st.payment_instructions end
  from public.platform_invoice_balances b
  where b.clinic_id = p_clinic_id and b.status = 'issued' and b.balance > 0
    and b.due_date <= v_today + st.reminder_days
  order by b.due_date
  limit 1;
end;
$$;

-- A payment unpauses (or activates) the clinic straight away.
create function public.after_platform_payment()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_clinic uuid;
begin
  select clinic_id into v_clinic from public.platform_invoices where id = new.invoice_id;
  perform public.begin_system_run();
  perform public.apply_subscription_rules(v_clinic);
  perform public.end_system_run();
  return new;
end;
$$;
create trigger platform_payments_rules after insert or update of voided_at on public.platform_payments
  for each row execute function public.after_platform_payment();

-- Pausing or cancelling by hand clears the automatic reason, so the rules leave it alone.
create or replace function public.set_clinic_status(p_clinic_id uuid, p_status public.clinic_status)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Only VETFLOW administrators can change clinic status' using errcode = '42501';
  end if;
  update public.clinics set status = p_status where id = p_clinic_id;
  if not found then
    raise exception 'Clinic not found';
  end if;
  if p_status = 'active' then
    update public.subscriptions
       set started_on = coalesce(started_on, public.manila_today()),
           status = case when status in ('trial', 'suspended', 'cancelled') then 'active'::public.subscription_status else status end,
           auto_reason = null, auto_at = null
     where clinic_id = p_clinic_id;
  elsif p_status in ('suspended', 'cancelled') then
    update public.subscriptions
       set status = p_status::text::public.subscription_status, auto_reason = null, auto_at = null
     where clinic_id = p_clinic_id;
  end if;
  perform public.log_event(p_clinic_id, 'clinic.status_changed', 'clinic', p_clinic_id::text,
                           jsonb_build_object('status', p_status));
end;
$$;

-- Your admin can see why a clinic was paused.
grant update (auto_rules, auto_invoices, reminder_days, pause_grace_days, cancel_grace_days) on public.platform_settings to authenticated;

revoke execute on all functions in schema public from public, anon;
revoke execute on function public.system_log(uuid, text, jsonb), public.apply_subscription_rules(uuid),
  public.begin_system_run(), public.end_system_run(), public.in_system_run() from authenticated;
grant execute on function
  public.run_subscription_rules(),
  public.check_my_clinic_billing(uuid),
  public.my_billing_notice(uuid),
  public.set_clinic_status(uuid, public.clinic_status),
  public.require_platform_admin(),
  public.log_event(uuid, text, text, text, jsonb)
  to authenticated;
grant execute on function public.public_clinic(text) to anon, authenticated;
grant execute on function public.submit_booking_request(text, text, text, text, text, text, text, text, date, time, text, boolean)
  to anon, authenticated;

-- ---------------------------------------------------------------------
-- Nightly at 00:05 Philippine time (16:05 UTC). Supabase includes pg_cron;
-- if it can't be turned on here, the rules still run whenever a clinic or
-- your admin opens VETFLOW.
-- ---------------------------------------------------------------------
do $$
begin
  create extension if not exists pg_cron;
  perform cron.unschedule(jobid) from cron.job where jobname = 'vetflow-subscription-rules';
  perform cron.schedule('vetflow-subscription-rules', '5 16 * * *', 'select public.run_subscription_rules()');
exception when others then
  raise notice 'Nightly job not scheduled (%). The rules still run when VETFLOW is opened.', sqlerrm;
end;
$$;
