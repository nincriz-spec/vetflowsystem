-- Use your own brand name instead of "VETFLOW" on subscription invoices.
-- Monthly invoice lines now read "<Business name> subscription · Month YYYY",
-- taking the name from Super Admin -> Business details. Safe to run more than once.

update public.platform_settings set business_name = 'CN' where business_name = 'VETFLOW';

create or replace function public.generate_subscription_invoices(p_month date)
returns int
language plpgsql security definer
set search_path = ''
as $$
declare
  v_start date := date_trunc('month', p_month)::date;
  v_end   date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_count int := 0;
  r       record;
  v_brand text := coalesce((select nullif(business_name, '') from public.platform_settings limit 1), 'CN');
begin
  perform public.require_platform_admin();

  for r in
    select c.id, s.monthly_fee
    from public.clinics c
    join public.subscriptions s on s.clinic_id = c.id
    where c.status = 'active'
      and s.status <> 'cancelled'
      and (s.started_on is null or s.started_on <= v_end)
      and not exists (
        select 1 from public.platform_invoices i
        where i.clinic_id = c.id and i.period_start = v_start and i.status = 'issued'
      )
    order by c.name
  loop
    perform public.create_platform_invoice(
      r.id,
      jsonb_build_array(jsonb_build_object(
        'kind', 'subscription',
        'description', v_brand || ' subscription · ' || to_char(v_start, 'FMMonth YYYY'),
        'quantity', 1,
        'unit_price', r.monthly_fee
      )),
      null, null, v_start, v_end, null
    );
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

