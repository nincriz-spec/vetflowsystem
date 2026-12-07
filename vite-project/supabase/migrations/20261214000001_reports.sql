-- =====================================================================
-- VETFLOW · Clinic reports
--
-- One function gathers the clinic's numbers for a date range: revenue
-- (billed, collected, by day, by payment method, by charge type),
-- appointments (by status, source, service, vet, day), customers (new,
-- returning, growth by month), popular services, inventory usage and
-- staff hours. Owners and admins only.
--
-- Run once, after 20261213000001_staff_time.sql.
-- =====================================================================

create function public.clinic_report(p_clinic_id uuid, p_from date, p_to date)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_tz   text;
  v_out  jsonb;
  v_att  jsonb := null;
begin
  if not public.is_clinic_manager(p_clinic_id) then raise exception 'Only the clinic owner or an admin can see reports' using errcode = '42501'; end if;
  if p_to < p_from then raise exception 'The end date is before the start date'; end if;
  if p_to - p_from > 366 then raise exception 'Choose up to one year'; end if;
  v_tz := coalesce((select timezone from public.clinics where id = p_clinic_id), 'Asia/Manila');

  with
  inv as (
    select b.* from public.clinic_invoice_balances b
    where b.clinic_id = p_clinic_id and b.status = 'issued' and b.issue_date between p_from and p_to
  ),
  pay as (
    select cp.* from public.clinic_payments cp
    where cp.clinic_id = p_clinic_id and cp.voided_at is null and cp.paid_on between p_from and p_to
  ),
  items as (
    select it.* from public.clinic_invoice_items it join inv on inv.id = it.invoice_id
  ),
  appt as (
    select a.*, (coalesce(a.start_at at time zone v_tz, a.requested_date::timestamp))::date as day
    from public.appointments a
    where a.clinic_id = p_clinic_id
      and (coalesce(a.start_at at time zone v_tz, a.requested_date::timestamp))::date between p_from and p_to
  ),
  days as (select d::date as day from generate_series(p_from, p_to, interval '1 day') d),
  -- customers active in the range (a visit or an invoice), and whether they were active before
  active as (
    select distinct customer_id from (
      select customer_id from appt where status in ('confirmed', 'completed')
      union select customer_id from inv
    ) x
  ),
  returning_c as (
    select a.customer_id from active a
    where exists (select 1 from public.appointments o where o.customer_id = a.customer_id and o.status = 'completed'
                    and (o.start_at at time zone v_tz)::date < p_from)
       or exists (select 1 from public.clinic_invoices o where o.customer_id = a.customer_id and o.status = 'issued' and o.issue_date < p_from)
  )
  select jsonb_build_object(
    'range', jsonb_build_object('from', p_from, 'to', p_to),
    'revenue', jsonb_build_object(
      'billed',      coalesce((select sum(total) from inv), 0),
      'discounts',   coalesce((select sum(discount) from inv), 0),
      'collected',   coalesce((select sum(amount) from pay), 0),
      'invoices',    (select count(*) from inv),
      'average',     coalesce((select round(avg(total), 2) from inv), 0),
      'outstanding_now', coalesce((select sum(balance) from public.clinic_invoice_balances
                                   where clinic_id = p_clinic_id and status = 'issued' and balance > 0), 0),
      'by_day', (select jsonb_agg(jsonb_build_object('day', d.day,
                    'billed', coalesce((select sum(total) from inv where issue_date = d.day), 0),
                    'collected', coalesce((select sum(amount) from pay where paid_on = d.day), 0)) order by d.day) from days d),
      'by_method', coalesce((select jsonb_agg(jsonb_build_object('method', method, 'amount', amt) order by amt desc)
                    from (select method, sum(amount) amt from pay group by method) m), '[]'),
      'by_kind', coalesce((select jsonb_agg(jsonb_build_object('kind', kind, 'amount', amt) order by amt desc)
                    from (select kind, sum(amount) amt from items group by kind) k), '[]')
    ),
    'appointments', jsonb_build_object(
      'total', (select count(*) from appt),
      'by_status', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from appt group by status) s), '{}'),
      'by_source', coalesce((select jsonb_object_agg(source, n) from (select source, count(*) n from appt group by source) s), '{}'),
      'by_day', (select jsonb_agg(jsonb_build_object('day', d.day, 'count',
                    (select count(*) from appt where day = d.day and status in ('confirmed', 'completed', 'no_show'))) order by d.day) from days d),
      'by_type', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'count', n) order by n desc)
                    from (select coalesce(t.name, 'Other') name, count(*) n from appt a
                          left join public.appointment_types t on t.id = a.appointment_type_id
                          where a.status in ('confirmed', 'completed') group by 1 order by 2 desc limit 10) x), '[]'),
      'by_vet', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'count', n) order by n desc)
                    from (select coalesce(p.full_name, 'Not assigned') name, count(*) n from appt a
                          left join public.profiles p on p.id = a.vet_id
                          where a.status in ('confirmed', 'completed') group by 1 order by 2 desc limit 10) x), '[]')
    ),
    'customers', jsonb_build_object(
      'total',     (select count(*) from public.customers where clinic_id = p_clinic_id),
      'new',       (select count(*) from public.customers where clinic_id = p_clinic_id
                     and (created_at at time zone v_tz)::date between p_from and p_to),
      'active',    (select count(*) from active),
      'returning', (select count(*) from returning_c),
      'pets_new',  (select count(*) from public.pets where clinic_id = p_clinic_id
                     and (created_at at time zone v_tz)::date between p_from and p_to),
      'growth', (select jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'),
                    'new', (select count(*) from public.customers c where c.clinic_id = p_clinic_id
                            and date_trunc('month', c.created_at at time zone v_tz) = m)) order by m)
                 from generate_series(date_trunc('month', p_to::timestamp) - interval '11 months', date_trunc('month', p_to::timestamp), interval '1 month') m)
    ),
    'services', coalesce((select jsonb_agg(jsonb_build_object('name', description, 'kind', kind, 'quantity', q, 'amount', amt) order by amt desc)
                  from (select description, min(kind::text) kind, sum(quantity) q, sum(amount) amt from items
                        group by lower(trim(description)), description order by sum(amount) desc limit 12) x), '[]'),
    'inventory', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'unit', unit, 'used', used, 'received', received, 'value', value) order by used desc)
                  from (select i.name, i.unit,
                               -sum(m.quantity) filter (where m.kind in ('out', 'billed')) + coalesce(sum(m.quantity) filter (where m.kind = 'returned'), 0) as used,
                               coalesce(sum(m.quantity) filter (where m.kind = 'in'), 0) as received,
                               round((-sum(m.quantity) filter (where m.kind in ('out', 'billed')) + coalesce(sum(m.quantity) filter (where m.kind = 'returned'), 0)) * coalesce(i.sell_price, 0), 2) as value
                        from public.stock_movements m join public.inventory_items i on i.id = m.item_id
                        where m.clinic_id = p_clinic_id and (m.created_at at time zone v_tz)::date between p_from and p_to
                        group by i.id, i.name, i.unit, i.sell_price
                        having sum(m.quantity) filter (where m.kind in ('out', 'billed')) is not null
                        order by 3 desc limit 15) x), '[]')
  ) into v_out;

  -- Staff hours (attendance works on up to two months at a time).
  if p_to - p_from <= 62 and p_from <= public.clinic_now_date(p_clinic_id) then
    select jsonb_agg(jsonb_build_object('name', full_name, 'days', days, 'minutes', minutes, 'late_days', late_days,
                                        'overtime', overtime, 'absent', absent, 'leave', leave) order by minutes desc)
      into v_att
    from (
      select full_name, count(*) filter (where clock_in is not null) days, sum(worked_minutes) minutes,
             count(*) filter (where late_minutes > 0) late_days, sum(overtime_minutes) overtime,
             count(*) filter (where status = 'absent') absent, count(*) filter (where status = 'leave') leave
      from public.attendance_days(p_clinic_id, p_from, least(p_to, public.clinic_now_date(p_clinic_id)))
      group by user_id, full_name
    ) a;
  end if;

  return v_out || jsonb_build_object('attendance', v_att);
end;
$$;

revoke execute on all functions in schema public from public, anon;
grant execute on function public.clinic_report(uuid, date, date) to authenticated;
grant execute on function public.public_clinic(text) to anon, authenticated;
grant execute on function public.submit_booking_request(text, text, text, text, text, text, text, text, date, time, text, boolean)
  to anon, authenticated;
