// Helpers for staff time: durations, clock times, weeks and statuses.

/** 485 → "8h 05m"; 0 → "—" */
export function hm(min) {
  const m = Math.round(Number(min) || 0);
  if (!m) return '—';
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/** Clock time of a timestamp in the clinic's zone: "8:02 AM" */
export function clockTime(ts, tz = 'Asia/Manila') {
  if (!ts) return '—';
  return new Date(ts).toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: tz });
}

/** "08:00:00" → "8:00 AM" */
export function wallTime(t) {
  if (!t) return '';
  const [h, m] = String(t).split(':').map(Number);
  const d = new Date(Date.UTC(2000, 0, 1, h, m));
  return d.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
}

export function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Monday of the week containing iso. */
export function mondayOf(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  const wd = (d.getUTCDay() + 6) % 7;
  return addDays(iso, -wd);
}

export function monthRange(iso) {
  const start = `${iso.slice(0, 7)}-01`;
  const d = new Date(`${start}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  d.setUTCDate(0);
  return [start, d.toISOString().slice(0, 10)];
}

export function shortDay(iso) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export const DAY_STATUS = {
  in: 'Working', break: 'On break', done: 'Done', no_clock_out: 'No clock-out', absent: 'Absent',
  not_in: 'Not in yet', scheduled: 'Scheduled', leave: 'On leave', off: 'Off',
};
export const DAY_TONE = {
  in: 'good', break: 'warn', done: 'neutral', no_clock_out: 'bad', absent: 'bad',
  not_in: 'warn', scheduled: 'neutral', leave: 'neutral', off: 'muted',
};
export const LEAVE_KINDS = { vacation: 'Vacation', sick: 'Sick', emergency: 'Emergency', unpaid: 'Unpaid', other: 'Other' };
export const REQ_STATUS = { pending: 'Waiting for approval', approved: 'Approved', declined: 'Declined', cancelled: 'Cancelled' };
export const REQ_TONE = { pending: 'warn', approved: 'good', declined: 'bad', cancelled: 'muted' };

/** Totals for a list of days (one person). */
export function totals(days) {
  return days.reduce((t, d) => ({
    worked: t.worked + (d.worked_minutes || 0),
    late: t.late + (d.late_minutes || 0),
    lateDays: t.lateDays + (d.late_minutes > 0 ? 1 : 0),
    overtime: t.overtime + (d.overtime_minutes || 0),
    daysWorked: t.daysWorked + (d.clock_in ? 1 : 0),
    absent: t.absent + (d.status === 'absent' ? 1 : 0),
    leave: t.leave + (d.status === 'leave' ? 1 : 0),
    missingOut: t.missingOut + (d.status === 'no_clock_out' ? 1 : 0),
  }), { worked: 0, late: 0, lateDays: 0, overtime: 0, daysWorked: 0, absent: 0, leave: 0, missingOut: 0 });
}
