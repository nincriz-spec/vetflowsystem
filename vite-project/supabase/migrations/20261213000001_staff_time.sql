-- =====================================================================
-- VETFLOW · Staff time: schedules, clock-in/out, breaks, attendance,
-- corrections and leave.
--
-- • Owners and admins plan shifts per person per day.
-- • Staff clock in and out (and take breaks) from VETFLOW; the server's
--   clock is used, so times can't be typed in.
-- • Lateness is measured against the shift start (or the clinic's opening
--   time when no shift is planned), after a grace period.
-- • Overtime is time worked beyond the shift (or the clinic's normal day).
-- • A forgotten clock-in/out is fixed by a correction request that the
--   owner or an admin approves. Leave works the same way.
--
-- Run once, after 20261212000001_subscription_rules.sql.
-- =====================================================================

alter table public.clinic_members add column job_title text check (job_title is null or length(job_title) <= 60);
grant update (job_title) on public.clinic_members to authenticated;

alter table public.clinics
  add column work_start          time not null default '08:00',
  add column work_end            time not null default '17:00',
  add column late_grace_minutes  int  not null default 10 check (late_grace_minutes between 0 and 120),
  add column break_minutes       int  not null default 60 check (break_minutes between 0 and 240);
grant update (work_start, work_end, late_grace_minutes, break_minutes) on public.clinics to authenticated;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table public.staff_shifts (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references public.clinics (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  work_date   date not null,
  start_time  time not null,
  end_time    time not null,
  note        text check (note is null or length(note) <= 120),
  created_at  timestamptz not null default now(),
  unique (clinic_id, user_id, work_date),
  check (end_time > start_time)
);
create index staff_shifts_day_idx on public.staff_shifts (clinic_id, work_date);

create table public.time_entries (
  id          uuid primary key default gen_random_uuid(),
  clinic_id   uuid not null references public.clinics (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  work_date   date not null,
  clock_in    timestamptz not null,
  clock_out   timestamptz,
  source      text not null default 'clock' check (source in ('clock', 'correction')),
  created_at  timestamptz not null default now(),
  unique (clinic_id, user_id, work_date),
  check (clock_out is null or clock_out > clock_in)
);
create index time_entries_day_idx on public.time_entries (clinic_id, work_date);

create table public.time_breaks (
  id          uuid primary key default gen_random_uuid(),
  entry_id    uuid not null references public.time_entries (id) on delete cascade,
  clinic_id   uuid not null,
  started_at  timestamptz not null,
  ended_at    timestamptz,
  check (ended_at is null or ended_at > started_at)
);
create index time_breaks_entry_idx on public.time_breaks (entry_id);

create table public.attendance_corrections (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null references public.clinics (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  work_date    date not null,
  clock_in     time not null,
  clock_out    time,
  break_minutes int check (break_minutes is null or break_minutes between 0 and 480),
  reason       text not null check (length(trim(reason)) between 3 and 300),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  reviewed_by  uuid references public.profiles (id) on delete set null,
  reviewed_at  timestamptz,
  review_note  text check (review_note is null or length(review_note) <= 300),
  created_at   timestamptz not null default now(),
  check (clock_out is null or clock_out > clock_in)
);
create index attendance_corrections_clinic_idx on public.attendance_corrections (clinic_id, status);

create table public.leave_requests (
  id           uuid primary key default gen_random_uuid(),
  clinic_id    uuid not null references public.clinics (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  kind         text not null check (kind in ('vacation', 'sick', 'emergency', 'unpaid', 'other')),
  start_date   date not null,
  end_date     date not null,
  reason       text check (reason is null or length(reason) <= 300),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'cancelled')),
  reviewed_by  uuid references public.profiles (id) on delete set null,
  reviewed_at  timestamptz,
  review_note  text check (review_note is null or length(review_note) <= 300),
  created_at   timestamptz not null default now(),
  check (end_date >= start_date and end_date - start_date <= 60)
);
create index leave_requests_clinic_idx on public.leave_requests (clinic_id, status, start_date);

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create function public.is_clinic_manager(p_clinic_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select public.has_clinic_role(p_clinic_id, array['owner', 'admin']::public.clinic_role[]);
$$;

create function public.clinic_tz(p_clinic_id uuid)
returns text
language sql stable security definer
set search_path = ''
as $$
  select coalesce((select timezone from public.clinics where id = p_clinic_id), 'Asia/Manila');
$$;

-- Clinic-local date + time → timestamptz
create function public.clinic_ts(p_clinic_id uuid, p_date date, p_time time)
returns timestamptz
language sql stable security definer
set search_path = ''
as $$
  select (p_date + p_time) at time zone public.clinic_tz(p_clinic_id);
$$;

-- ---------------------------------------------------------------------
-- Time clock (for the signed-in staff member, server time)
-- ---------------------------------------------------------------------
create function public.clock_action(p_clinic_id uuid, p_action text)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  v_today date;
  e       public.time_entries;
  v_open  uuid;
begin
  if not public.is_clinic_member(p_clinic_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  v_today := public.clinic_now_date(p_clinic_id);
  select * into e from public.time_entries where clinic_id = p_clinic_id and user_id = auth.uid() and work_date = v_today for update;
  select id into v_open from public.time_breaks where entry_id = e.id and ended_at is null;

  if p_action = 'in' then
    if e.id is not null and e.clock_out is null then raise exception 'You are already clocked in'; end if;
    if e.id is not null then raise exception 'You already clocked out today. Ask for a correction if that was a mistake.'; end if;
    insert into public.time_entries (clinic_id, user_id, work_date, clock_in) values (p_clinic_id, auth.uid(), v_today, now());
    return 'Clocked in';
  elsif p_action = 'break' then
    if e.id is null or e.clock_out is not null then raise exception 'Clock in first'; end if;
    if v_open is not null then raise exception 'You are already on a break'; end if;
    insert into public.time_breaks (entry_id, clinic_id, started_at) values (e.id, p_clinic_id, now());
    return 'Break started';
  elsif p_action = 'resume' then
    if v_open is null then raise exception 'You are not on a break'; end if;
    update public.time_breaks set ended_at = now() where id = v_open;
    return 'Back from break';
  elsif p_action = 'out' then
    if e.id is null or e.clock_out is not null then raise exception 'You are not clocked in'; end if;
    if v_open is not null then update public.time_breaks set ended_at = now() where id = v_open; end if;
    update public.time_entries set clock_out = now() where id = e.id;
    return 'Clocked out';
  end if;
  raise exception 'Unknown action';
end;
$$;

-- ---------------------------------------------------------------------
-- Attendance per person per day: scheduled, worked, late, overtime, leave.
-- Staff see their own days; owners and admins see everyone.
-- ---------------------------------------------------------------------
create function public.attendance_days(p_clinic_id uuid, p_from date, p_to date, p_user_id uuid default null)
returns table (
  user_id uuid, full_name text, job_title text, role public.clinic_role, work_date date,
  shift_start time, shift_end time, clock_in timestamptz, clock_out timestamptz,
  on_break boolean, break_minutes int, worked_minutes int, late_minutes int, overtime_minutes int,
  leave_kind text, status text, corrected boolean
)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  c        public.clinics;
  v_today  date;
  v_mgr    boolean;
begin
  if not public.is_clinic_member(p_clinic_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_to < p_from or p_to - p_from > 62 then raise exception 'Choose up to two months'; end if;
  v_mgr := public.is_clinic_manager(p_clinic_id);
  if not v_mgr and p_user_id is distinct from auth.uid() then p_user_id := auth.uid(); end if;
  select * into c from public.clinics where id = p_clinic_id;
  v_today := public.clinic_now_date(p_clinic_id);

  return query
  with people as (
    select m.user_id, p.full_name, m.job_title, m.role
    from public.clinic_members m join public.profiles p on p.id = m.user_id
    where m.clinic_id = p_clinic_id and m.is_active and (p_user_id is null or m.user_id = p_user_id)
  ),
  days as (select d::date as work_date from generate_series(p_from, p_to, interval '1 day') d),
  grid as (
    select pe.*, d.work_date, s.start_time, s.end_time, e.id as entry_id, e.clock_in, e.clock_out, e.source,
           (select l.kind from public.leave_requests l
             where l.clinic_id = p_clinic_id and l.user_id = pe.user_id and l.status = 'approved'
               and d.work_date between l.start_date and l.end_date limit 1) as leave_kind
    from people pe cross join days d
    left join public.staff_shifts s on s.clinic_id = p_clinic_id and s.user_id = pe.user_id and s.work_date = d.work_date
    left join public.time_entries e on e.clinic_id = p_clinic_id and e.user_id = pe.user_id and e.work_date = d.work_date
  ),
  calc as (
    select g.*,
      coalesce((select sum(extract(epoch from (coalesce(b.ended_at, case when g.clock_out is null then now() else g.clock_out end) - b.started_at)))::int / 60
                from public.time_breaks b where b.entry_id = g.entry_id), 0) as brk,
      exists (select 1 from public.time_breaks b where b.entry_id = g.entry_id and b.ended_at is null) as onbrk,
      -- planned minutes: the shift, else the clinic's day minus its normal break
      case when g.start_time is not null then extract(epoch from (g.end_time - g.start_time))::int / 60
           else greatest(extract(epoch from (c.work_end - c.work_start))::int / 60 - c.break_minutes, 0) end as planned,
      public.clinic_ts(p_clinic_id, g.work_date, coalesce(g.start_time, c.work_start)) as due_in
    from grid g
  )
  select k.user_id, k.full_name, k.job_title, k.role, k.work_date, k.start_time, k.end_time, k.clock_in, k.clock_out,
         k.onbrk, k.brk,
         case when k.clock_in is null then 0
              else greatest(extract(epoch from (coalesce(k.clock_out, now()) - k.clock_in))::int / 60 - k.brk, 0) end,
         case when k.clock_in is not null and k.clock_in > k.due_in + make_interval(mins => c.late_grace_minutes)
              then (extract(epoch from (k.clock_in - k.due_in))::int / 60) else 0 end,
         case when k.clock_out is null then 0
              else greatest(extract(epoch from (k.clock_out - k.clock_in))::int / 60 - k.brk - k.planned, 0) end,
         k.leave_kind,
         case
           when k.leave_kind is not null and k.clock_in is null then 'leave'
           when k.clock_in is not null and k.clock_out is null and k.work_date = v_today then (case when k.onbrk then 'break' else 'in' end)
           when k.clock_in is not null and k.clock_out is null then 'no_clock_out'
           when k.clock_in is not null then 'done'
           when k.start_time is not null and k.work_date < v_today then 'absent'
           when k.start_time is not null and k.work_date = v_today and now() > k.due_in + make_interval(mins => c.late_grace_minutes) then 'not_in'
           when k.start_time is not null then 'scheduled'
           else 'off'
         end,
         coalesce(k.source = 'correction', false)
  from calc k
  order by k.work_date, k.full_name;
end;
$$;

-- ---------------------------------------------------------------------
-- Shifts (owners and admins)
-- ---------------------------------------------------------------------
create function public.set_shift(p_clinic_id uuid, p_user_id uuid, p_date date, p_start time, p_end time, p_note text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not public.is_clinic_manager(p_clinic_id) then raise exception 'Only the clinic owner or an admin can plan shifts' using errcode = '42501'; end if;
  if not exists (select 1 from public.clinic_members where clinic_id = p_clinic_id and user_id = p_user_id and is_active) then
    raise exception 'Staff member not found';
  end if;
  if p_start is null then
    delete from public.staff_shifts where clinic_id = p_clinic_id and user_id = p_user_id and work_date = p_date;
    return;
  end if;
  if p_end <= p_start then raise exception 'The shift must end after it starts'; end if;
  insert into public.staff_shifts (clinic_id, user_id, work_date, start_time, end_time, note)
  values (p_clinic_id, p_user_id, p_date, p_start, p_end, nullif(trim(p_note), ''))
  on conflict (clinic_id, user_id, work_date) do update set start_time = excluded.start_time, end_time = excluded.end_time, note = excluded.note;
end;
$$;

-- Copy a week of shifts (Mon–Sun starting p_from_monday) to the next week.
create function public.copy_shifts_week(p_clinic_id uuid, p_from_monday date)
returns int
language plpgsql security definer
set search_path = ''
as $$
declare
  v_n int;
begin
  if not public.is_clinic_manager(p_clinic_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  insert into public.staff_shifts (clinic_id, user_id, work_date, start_time, end_time, note)
  select s.clinic_id, s.user_id, s.work_date + 7, s.start_time, s.end_time, s.note
  from public.staff_shifts s
  join public.clinic_members m on m.clinic_id = s.clinic_id and m.user_id = s.user_id and m.is_active
  where s.clinic_id = p_clinic_id and s.work_date between p_from_monday and p_from_monday + 6
  on conflict (clinic_id, user_id, work_date) do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

-- ---------------------------------------------------------------------
-- Corrections and leave
-- ---------------------------------------------------------------------
create function public.request_correction(p_clinic_id uuid, p_date date, p_in time, p_out time, p_break_minutes int, p_reason text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_clinic_member(p_clinic_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_date > public.clinic_now_date(p_clinic_id) then raise exception 'You can’t correct a future day'; end if;
  if p_date < public.clinic_now_date(p_clinic_id) - 60 then raise exception 'That day is too long ago'; end if;
  if exists (select 1 from public.attendance_corrections where clinic_id = p_clinic_id and user_id = auth.uid() and work_date = p_date and status = 'pending') then
    raise exception 'You already have a correction waiting for that day';
  end if;
  insert into public.attendance_corrections (clinic_id, user_id, work_date, clock_in, clock_out, break_minutes, reason)
  values (p_clinic_id, auth.uid(), p_date, p_in, p_out, p_break_minutes, trim(p_reason))
  returning id into v_id;
  return v_id;
end;
$$;

create function public.review_correction(p_id uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  r       public.attendance_corrections;
  v_entry uuid;
  v_in    timestamptz;
  v_out   timestamptz;
begin
  select * into r from public.attendance_corrections where id = p_id for update;
  if r.id is null or not public.is_clinic_manager(r.clinic_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if r.status <> 'pending' then raise exception 'This request was already handled'; end if;
  if r.user_id = auth.uid() and not public.has_clinic_role(r.clinic_id, array['owner']::public.clinic_role[]) then
    raise exception 'Someone else must approve your own request';
  end if;
  update public.attendance_corrections
     set status = case when p_approve then 'approved' else 'declined' end, reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(trim(p_note), '')
   where id = r.id;
  if not p_approve then return; end if;

  v_in  := public.clinic_ts(r.clinic_id, r.work_date, r.clock_in);
  v_out := case when r.clock_out is null then null else public.clinic_ts(r.clinic_id, r.work_date, r.clock_out) end;
  insert into public.time_entries (clinic_id, user_id, work_date, clock_in, clock_out, source)
  values (r.clinic_id, r.user_id, r.work_date, v_in, v_out, 'correction')
  on conflict (clinic_id, user_id, work_date) do update set clock_in = excluded.clock_in, clock_out = excluded.clock_out, source = 'correction'
  returning id into v_entry;
  if r.break_minutes is not null then
    delete from public.time_breaks where entry_id = v_entry;
    if r.break_minutes > 0 then
      insert into public.time_breaks (entry_id, clinic_id, started_at, ended_at)
      values (v_entry, r.clinic_id, v_in + interval '4 hours', v_in + interval '4 hours' + make_interval(mins => r.break_minutes));
    end if;
  end if;
  perform public.log_event(r.clinic_id, 'attendance.corrected', 'time_entry', v_entry::text,
    jsonb_build_object('user_id', r.user_id, 'date', r.work_date));
end;
$$;

create function public.request_leave(p_clinic_id uuid, p_kind text, p_start date, p_end date, p_reason text default null)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_clinic_member(p_clinic_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if p_end < p_start then raise exception 'The last day is before the first day'; end if;
  if exists (select 1 from public.leave_requests where clinic_id = p_clinic_id and user_id = auth.uid()
             and status in ('pending', 'approved') and daterange(start_date, end_date, '[]') && daterange(p_start, p_end, '[]')) then
    raise exception 'You already have leave on some of those days';
  end if;
  insert into public.leave_requests (clinic_id, user_id, kind, start_date, end_date, reason)
  values (p_clinic_id, auth.uid(), p_kind, p_start, p_end, nullif(trim(p_reason), ''))
  returning id into v_id;
  return v_id;
end;
$$;

create function public.review_leave(p_id uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  r public.leave_requests;
begin
  select * into r from public.leave_requests where id = p_id for update;
  if r.id is null or not public.is_clinic_manager(r.clinic_id) then raise exception 'Not allowed' using errcode = '42501'; end if;
  if r.status <> 'pending' then raise exception 'This request was already handled'; end if;
  if r.user_id = auth.uid() and not public.has_clinic_role(r.clinic_id, array['owner']::public.clinic_role[]) then
    raise exception 'Someone else must approve your own request';
  end if;
  update public.leave_requests
     set status = case when p_approve then 'approved' else 'declined' end, reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(trim(p_note), '')
   where id = r.id;
  perform public.log_event(r.clinic_id, case when p_approve then 'leave.approved' else 'leave.declined' end, 'leave_request', r.id::text,
    jsonb_build_object('user_id', r.user_id, 'from', r.start_date, 'to', r.end_date));
end;
$$;

-- Cancel your own request (pending, or approved leave that hasn't started).
create function public.cancel_my_request(p_kind text, p_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if p_kind = 'leave' then
    update public.leave_requests set status = 'cancelled'
     where id = p_id and user_id = auth.uid()
       and (status = 'pending' or (status = 'approved' and start_date > public.clinic_now_date(clinic_id)));
  else
    update public.attendance_corrections set status = 'cancelled' where id = p_id and user_id = auth.uid() and status = 'pending';
  end if;
  if not found then raise exception 'This request can no longer be cancelled'; end if;
end;
$$;

-- ---------------------------------------------------------------------
-- Security: reads only; every change goes through the functions above.
-- ---------------------------------------------------------------------
alter table public.staff_shifts            enable row level security;
alter table public.time_entries            enable row level security;
alter table public.time_breaks             enable row level security;
alter table public.attendance_corrections  enable row level security;
alter table public.leave_requests          enable row level security;

-- The whole team sees the schedule and who's on leave; time records are private to the person and managers.
create policy "staff_shifts: team reads" on public.staff_shifts for select to authenticated using (public.is_clinic_member(clinic_id));
create policy "leave_requests: team reads approved, own, managers all" on public.leave_requests for select to authenticated
  using (public.is_clinic_member(clinic_id) and (status = 'approved' or user_id = auth.uid() or public.is_clinic_manager(clinic_id)));
create policy "time_entries: own or managers" on public.time_entries for select to authenticated
  using (public.is_clinic_member(clinic_id) and (user_id = auth.uid() or public.is_clinic_manager(clinic_id)));
create policy "time_breaks: own or managers" on public.time_breaks for select to authenticated
  using (exists (select 1 from public.time_entries e where e.id = entry_id
                 and public.is_clinic_member(e.clinic_id) and (e.user_id = auth.uid() or public.is_clinic_manager(e.clinic_id))));
create policy "attendance_corrections: own or managers" on public.attendance_corrections for select to authenticated
  using (public.is_clinic_member(clinic_id) and (user_id = auth.uid() or public.is_clinic_manager(clinic_id)));

revoke all on public.staff_shifts, public.time_entries, public.time_breaks, public.attendance_corrections, public.leave_requests from anon, authenticated;
grant select on public.staff_shifts, public.time_entries, public.time_breaks, public.attendance_corrections, public.leave_requests to authenticated;

revoke execute on all functions in schema public from public, anon;
grant execute on function
  public.is_clinic_manager(uuid),
  public.clock_action(uuid, text),
  public.attendance_days(uuid, date, date, uuid),
  public.set_shift(uuid, uuid, date, time, time, text),
  public.copy_shifts_week(uuid, date),
  public.request_correction(uuid, date, time, time, int, text),
  public.review_correction(uuid, boolean, text),
  public.request_leave(uuid, text, date, date, text),
  public.review_leave(uuid, boolean, text),
  public.cancel_my_request(text, uuid)
  to authenticated;
revoke execute on function public.clinic_ts(uuid, date, time), public.clinic_tz(uuid) from authenticated;
grant execute on function public.public_clinic(text) to anon, authenticated;
grant execute on function public.submit_booking_request(text, text, text, text, text, text, text, text, date, time, text, boolean)
  to anon, authenticated;
