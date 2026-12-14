/** 'high', 'low' or null for a lab value against its normal range. */
export function labFlag(v) {
  const n = Number(v?.value);
  if (v?.value === '' || v?.value == null || Number.isNaN(n)) return null;
  if (v.high !== '' && v.high != null && n > Number(v.high)) return 'high';
  if (v.low !== '' && v.low != null && n < Number(v.low)) return 'low';
  return null;
}
