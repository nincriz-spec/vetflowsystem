import { BRAND } from '../brand.js';
import { dateOnly, METHOD_LABELS, monthLabel, PAYMENT_STATUS_LABELS, peso } from '../utils/format.js';

function SellerBlock({ seller }) {
  return (
    <div className="doc-seller">
      <strong>{seller?.business_name || 'VETFLOW'}</strong>
      {seller?.owner_name && <span>{seller.owner_name}</span>}
      {seller?.address && <span>{seller.address}</span>}
      {(seller?.email || seller?.phone) && <span>{[seller.email, seller.phone].filter(Boolean).join(' · ')}</span>}
      {seller?.tin && <span>TIN {seller.tin}</span>}
    </div>
  );
}

/** A printable VETFLOW subscription invoice. */
export function InvoiceDocument({ invoice, items, payments, balance }) {
  const active = payments.filter((p) => !p.voided_at);
  const status = balance?.payment_status ?? 'unpaid';
  return (
    <article className="doc" aria-label={`Invoice ${invoice.number}`}>
      <header className="doc-head">
        <SellerBlock seller={invoice.seller} />
        <div className="doc-title">
          <h2>Invoice</h2>
          <span className="mono">{invoice.number}</span>
          <span className={`doc-stamp stamp-${status}`}>{PAYMENT_STATUS_LABELS[status]}</span>
        </div>
      </header>

      <div className="doc-meta">
        <div><span>Bill to</span><strong>{invoice.bill_to_name}</strong>{invoice.bill_to_address && <em>{invoice.bill_to_address}</em>}{invoice.bill_to_email && <em>{invoice.bill_to_email}</em>}</div>
        <div><span>Issue date</span>{dateOnly(invoice.issue_date)}</div>
        <div><span>Due date</span>{dateOnly(invoice.due_date)}</div>
        {invoice.period_start && <div><span>Service period</span>{monthLabel(invoice.period_start)}</div>}
      </div>

      <div className="table-wrap">
        <table className="table doc-table">
          <thead><tr><th>Description</th><th className="num">Qty</th><th className="num">Unit price</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {items.map((it) => (
              <tr key={it.id}><td>{it.description}</td><td className="num">{Number(it.quantity)}</td><td className="num">{peso(it.unit_price)}</td><td className="num">{peso(it.amount)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>

      <dl className="doc-totals">
        <dt>Total</dt><dd>{peso(balance?.total ?? 0)}</dd>
        <dt>Paid</dt><dd>{peso(balance?.paid ?? 0)}</dd>
        <dt className="strong">Balance due</dt><dd className="strong">{peso(balance?.balance ?? 0)}</dd>
      </dl>

      {active.length > 0 && (
        <p className="doc-note">Receipts: {active.map((p) => `${p.receipt_number} (${peso(p.amount)}, ${dateOnly(p.paid_on)})`).join('; ')}</p>
      )}
      {invoice.status === 'void' && <p className="doc-void">Void: {invoice.void_reason}</p>}
      {invoice.notes && <p className="doc-note">{invoice.notes}</p>}
      {invoice.seller?.payment_instructions && invoice.status !== 'void' && (
        <div className="doc-pay"><strong>How to pay</strong><p>{invoice.seller.payment_instructions}</p></div>
      )}
    </article>
  );
}

/** A printable official receipt for one payment. */
export function ReceiptDocument({ invoice, payment, balance }) {
  return (
    <article className="doc" aria-label={`Receipt ${payment.receipt_number}`}>
      <header className="doc-head">
        <SellerBlock seller={invoice.seller} />
        <div className="doc-title">
          <h2>Official receipt</h2>
          <span className="mono">{payment.receipt_number}</span>
          {payment.voided_at && <span className="doc-stamp stamp-void">Void</span>}
        </div>
      </header>
      <div className="doc-amount">{peso(payment.amount)}</div>
      <dl className="doc-rows">
        <dt>Received from</dt><dd>{invoice.bill_to_name}</dd>
        <dt>For invoice</dt><dd className="mono">{invoice.number}</dd>
        <dt>Payment method</dt><dd>{METHOD_LABELS[payment.method]}{payment.reference ? ` · ref ${payment.reference}` : ''}</dd>
        <dt>Date paid</dt><dd>{dateOnly(payment.paid_on)}</dd>
        <dt>Invoice balance now</dt><dd>{peso(balance?.balance ?? 0)}</dd>
      </dl>
      {payment.voided_at && <p className="doc-void">Voided: {payment.void_reason}</p>}
      <p className="doc-note">Thank you for subscribing to {BRAND.product} by {BRAND.owner}.</p>
    </article>
  );
}
