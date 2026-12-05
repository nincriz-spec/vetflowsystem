import { PAYMENT_STATUS_LABELS, STATUS_LABELS } from '../utils/format.js';

const TONE = {
  paid: 'good', active: 'good',
  partial: 'warn', setup: 'warn', trial: 'warn', past_due: 'warn',
  unpaid: 'neutral',
  overdue: 'bad', suspended: 'bad',
  void: 'muted', cancelled: 'muted',
};

export default function StatusBadge({ status }) {
  const label = PAYMENT_STATUS_LABELS[status] ?? STATUS_LABELS[status] ?? status;
  return <span className={`badge badge-${TONE[status] ?? 'neutral'}`}>{label}</span>;
}
