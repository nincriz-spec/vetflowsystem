// Formatting helpers shared by every portal.

export const ROLE_LABELS = {
  owner: 'Owner',
  admin: 'Administrator',
  veterinarian: 'Veterinarian',
  receptionist: 'Receptionist',
  assistant: 'Veterinary assistant',
};

export const STATUS_LABELS = {
  setup: 'Setting up',
  active: 'Active',
  suspended: 'Suspended',
  cancelled: 'Cancelled',
  trial: 'Trial',
  past_due: 'Past due',
};

export function peso(amount) {
  return new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    maximumFractionDigits: Number(amount) % 1 ? 2 : 0,
  }).format(Number(amount) || 0);
}

export function longDate(value = new Date()) {
  return new Date(value).toLocaleDateString('en-PH', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });
}

export function shortDate(value) {
  return new Date(value).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function initials(name = '') {
  return name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '?';
}

export function slugify(text = '') {
  return text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

export function greeting(date = new Date()) {
  const h = date.getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

// ----- Billing -----
export const METHOD_LABELS = {
  bank_transfer: 'Bank transfer',
  gcash: 'GCash',
  maya: 'Maya',
  cash: 'Cash',
  card: 'Card',
  other: 'Other',
};

export const PAYMENT_STATUS_LABELS = {
  unpaid: 'Unpaid',
  partial: 'Partially paid',
  paid: 'Paid',
  overdue: 'Overdue',
  void: 'Void',
};

// Local calendar date as YYYY-MM-DD (never toISOString, which shifts to UTC).
export function isoDate(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

// Parse a YYYY-MM-DD string as a local date (date-only strings otherwise parse as UTC).
export function parseDate(value) {
  if (!value) return null;
  const [y, m, d] = String(value).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function dateOnly(value) {
  const d = parseDate(value);
  return d ? d.toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
}

export function monthLabel(value) {
  const d = typeof value === 'string' ? parseDate(value.length === 7 ? `${value}-01` : value) : value;
  return d.toLocaleDateString('en-PH', { month: 'long', year: 'numeric' });
}

export function daysBetween(from, to = new Date()) {
  const a = parseDate(from);
  const b = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((b - a) / 86400000);
}

export function downloadCsv(filename, rows) {
  const cell = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = rows.map((r) => r.map(cell).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
