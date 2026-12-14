// Shared helpers for appointments, pets and the pet owner portal.

export const APPT_STATUS = {
  requested: 'Requested',
  confirmed: 'Confirmed',
  declined: 'Declined',
  cancelled: 'Cancelled',
  completed: 'Completed',
  no_show: 'No-show',
};

export const APPT_TONE = {
  requested: 'warn', confirmed: 'good', completed: 'neutral',
  declined: 'bad', cancelled: 'muted', no_show: 'bad',
};

export const SOURCE_LABELS = {
  portal: 'Client account', website: 'Website', staff: 'Staff', phone: 'Phone', walk_in: 'Walk-in',
};

export const SPECIES = [
  ['dog', 'Dog'], ['cat', 'Cat'], ['rabbit', 'Rabbit'], ['bird', 'Bird'],
  ['hamster', 'Hamster'], ['guinea_pig', 'Guinea pig'], ['reptile', 'Reptile'], ['other', 'Other'],
];
export const SPECIES_LABEL = Object.fromEntries(SPECIES);

export const SEX = [['unknown', 'Not sure'], ['female', 'Female'], ['male', 'Male']];

/** Today's date (YYYY-MM-DD) in a time zone. */
export function todayIn(tz = 'Asia/Manila', addDays = 0) {
  const d = new Date(Date.now() + addDays * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** "Mon 7 Dec, 10:30 AM" in the clinic's time zone. */
export function whenLabel(ts, tz = 'Asia/Manila') {
  if (!ts) return '';
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  }).format(new Date(ts));
}

export function timeLabel(ts, tz = 'Asia/Manila') {
  return new Intl.DateTimeFormat('en-PH', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(ts));
}

/** Local date of a timestamp in the clinic's time zone, YYYY-MM-DD. */
export function dateIn(ts, tz = 'Asia/Manila') {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ts));
}

export function hhmmIn(ts, tz = 'Asia/Manila') {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ts));
}

/** "Mon 7 Dec" from YYYY-MM-DD (no time zone shift). */
export function dayLabel(iso) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-PH', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** "10:30 AM" from "10:30" or "10:30:00". */
export function hhmmLabel(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return `${(h + 11) % 12 + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Half-hour slots from 8:00 to 17:30. */
export const TIME_SLOTS = Array.from({ length: 20 }, (_, i) => {
  const t = 8 * 60 + i * 30;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
});

export function ageLabel(birth) {
  if (!birth) return '';
  const [y, m, d] = birth.split('-').map(Number);
  const now = new Date();
  let months = (now.getFullYear() - y) * 12 + (now.getMonth() - (m - 1)) - (now.getDate() < d ? 1 : 0);
  if (months < 0) return '';
  if (months < 12) return `${months} mo`;
  return `${Math.floor(months / 12)} yr${months >= 24 ? 's' : ''}`;
}

// Columns to load for an appointment with everything a screen shows.
export const APPT_SELECT =
  'id, clinic_id, status, source, requested_date, requested_time, start_at, end_at, owner_notes, clinic_message, created_at, vet_id, '
  + 'customer_id, pet_id, appointment_type_id, video_link, '
  + 'pets(name, species, breed, temperament, birth_date), customers(full_name, phone, email), appointment_types(name, duration_minutes, is_online), vet:profiles(full_name)';
