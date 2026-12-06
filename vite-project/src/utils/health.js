// Helpers for pet conditions, medicines and dose reminders.
import { hhmmLabel } from './booking.js';

export const CONDITION_STATUS = { active: 'Active', chronic: 'Long-term', resolved: 'Resolved' };
export const CONDITION_TONE = { active: 'warn', chronic: 'neutral', resolved: 'good' };

/** "08:00:00" → "8:00 AM" */
export const doseTimeLabel = (t) => hhmmLabel(String(t).slice(0, 5));

/** Is the medicine meant to be given on this day (YYYY-MM-DD)? */
export function onCourse(med, day) {
  return med.is_active && med.start_date <= day && (!med.end_date || med.end_date >= day);
}

/** "Every day at 8:00 AM and 8:00 PM" / "As needed" */
export function scheduleLabel(med) {
  const times = med.dose_times ?? [];
  if (!times.length) return 'As needed';
  const list = times.map(doseTimeLabel);
  const joined = list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0];
  return `Every day at ${joined}`;
}

/** "Until Dec 12 · 6 days left" / "Ongoing" / "Ended Dec 1" / "Stopped" */
export function courseLabel(med, today) {
  if (!med.is_active) return 'Stopped';
  if (med.start_date > today) return `Starts ${shortDay(med.start_date)}`;
  if (!med.end_date) return 'Ongoing';
  if (med.end_date < today) return `Finished ${shortDay(med.end_date)}`;
  const left = Math.round((new Date(`${med.end_date}T00:00:00Z`) - new Date(`${today}T00:00:00Z`)) / 86400000) + 1;
  return `Until ${shortDay(med.end_date)} · ${left} day${left === 1 ? '' : 's'} left`;
}

export function isCurrent(med, today) {
  return med.is_active && (!med.end_date || med.end_date >= today);
}

function shortDay(iso) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

/**
 * The doses due on a day, in time order, with whether each was given and
 * whether it is late (more than 30 minutes past, not given).
 * meds need a `pets` join ({ name }) when listing several pets.
 */
export function dosesForDay(meds, doses, day, nowHHMM) {
  const given = new Set(doses.map((d) => `${d.medication_id}|${d.dose_date}|${String(d.dose_time).slice(0, 5)}`));
  const out = [];
  for (const m of meds) {
    if (!onCourse(m, day)) continue;
    for (const t of m.dose_times ?? []) {
      const hhmm = String(t).slice(0, 5);
      const done = given.has(`${m.id}|${day}|${hhmm}`);
      out.push({ med: m, time: hhmm, given: done, late: !done && nowHHMM != null && minutes(nowHHMM) - minutes(hhmm) > 30, due: !done && nowHHMM != null && Math.abs(minutes(nowHHMM) - minutes(hhmm)) <= 30 });
    }
  }
  return out.sort((a, b) => a.time.localeCompare(b.time) || a.med.name.localeCompare(b.med.name));
}

const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Current time in the clinic's zone as "HH:MM". */
export function nowHHMM(tz = 'Asia/Manila') {
  return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: tz }).format(new Date());
}
