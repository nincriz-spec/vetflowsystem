// Printable clinic invoice and official receipt.
// Self-contained (no app imports) so the clinic website uses the same file.

const peso = (n) => new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(Number(n) || 0);
const day = (iso) => (iso ? new Date(`${String(iso).slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-PH', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }) : '');

export const CHARGE_KINDS = { consultation: 'Consultation', treatment: 'Treatment', medicine: 'Medicine', service: 'Service', other: 'Other' };
export const METHODS = { cash: 'Cash', gcash: 'GCash', maya: 'Maya', card: 'Card', bank_transfer: 'Bank transfer', other: 'Other' };
export const PAY_STATUS = { unpaid: 'Unpaid', partial: 'Partly paid', paid: 'Paid', overdue: 'Overdue', void: 'Void' };
export const PAY_TONE = { unpaid: 'neutral', partial: 'warn', paid: 'good', overdue: 'bad', void: 'muted' };
export { peso, day as docDate };

function Header({ clinic, title, number, stamp }) {
  return (
    <header className="doc-head">
      <div className="doc-seller">
        <strong>{clinic?.name}</strong>
        {clinic?.address && <span>{clinic.address}</span>}
        {(clinic?.phone || clinic?.email) && <span>{[clinic.phone, clinic.email].filter(Boolean).join(' · ')}</span>}
        {clinic?.tin && <span>TIN {clinic.tin}</span>}
      </div>
      <div className="doc-title">
        <h2>{title}</h2>
        <span className="mono">{number}</span>
        {stamp && <span className={`doc-stamp stamp-${stamp}`}>{PAY_STATUS[stamp]}</span>}
      </div>
    </header>
  );
}

/** A clinic invoice: lines, discount, payments, balance. */
export function ClinicInvoiceDoc({ clinic, invoice, items, payments, balance, petName }) {
  const active = payments.filter((p) => !p.voided_at);
  const status = balance?.payment_status ?? 'unpaid';
  return (
    <article className="doc" aria-label={`Invoice ${invoice.number}`}>
      <Header clinic={clinic} title="Invoice" number={invoice.number} stamp={status} />
      <div className="doc-meta">
        <div><span>Bill to</span><strong>{invoice.bill_to_name}</strong>{petName && <em>For {petName}</em>}</div>
        <div><span>Invoice date</span>{day(invoice.issue_date)}</div>
        <div><span>Due</span>{invoice.due_date === invoice.issue_date ? 'On receipt' : day(invoice.due_date)}</div>
      </div>
      <div className="table-wrap">
        <table className="table doc-table">
          <thead><tr><th>Description</th><th className="num">Qty</th><th className="num">Price</th><th className="num">Amount</th></tr></thead>
          <tbody>
            {items.map((it) => (
              <tr key={it.id}>
                <td>{it.description}<span className="doc-kind">{CHARGE_KINDS[it.kind]}</span></td>
                <td className="num">{Number(it.quantity)}</td>
                <td className="num">{peso(it.unit_price)}</td>
                <td className="num">{peso(it.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="doc-totals">
        {Number(balance?.discount) > 0 && <><dt>Subtotal</dt><dd>{peso(balance.subtotal)}</dd><dt>Discount{invoice.discount_note ? ` (${invoice.discount_note})` : ''}</dt><dd>−{peso(balance.discount)}</dd></>}
        <dt>Total</dt><dd>{peso(balance?.total)}</dd>
        <dt>Paid</dt><dd>{peso(balance?.paid)}</dd>
        <dt className="strong">Balance due</dt><dd className="strong">{peso(balance?.balance)}</dd>
      </dl>
      {active.length > 0 && (
        <p className="doc-note">Receipts: {active.map((p) => `${p.receipt_number} (${peso(p.amount)}, ${day(p.paid_on)})`).join('; ')}</p>
      )}
      {invoice.status === 'void' && <p className="doc-void">Void: {invoice.void_reason}</p>}
      {invoice.notes && <p className="doc-note">{invoice.notes}</p>}
      {clinic?.invoice_footer && <p className="doc-note doc-footer">{clinic.invoice_footer}</p>}
    </article>
  );
}

/** An official receipt for one payment. */
export function ClinicReceiptDoc({ clinic, invoice, payment, balance }) {
  return (
    <article className="doc" aria-label={`Receipt ${payment.receipt_number}`}>
      <Header clinic={clinic} title="Official receipt" number={payment.receipt_number} stamp={payment.voided_at ? 'void' : null} />
      <div className="doc-amount">{peso(payment.amount)}</div>
      <dl className="doc-rows">
        <dt>Received from</dt><dd>{invoice.bill_to_name}</dd>
        <dt>For invoice</dt><dd className="mono">{invoice.number}</dd>
        <dt>Payment method</dt><dd>{METHODS[payment.method]}{payment.reference ? ` · ref ${payment.reference}` : ''}</dd>
        <dt>Date paid</dt><dd>{day(payment.paid_on)}</dd>
        <dt>Invoice balance now</dt><dd>{peso(balance?.balance)}</dd>
      </dl>
      {payment.voided_at && <p className="doc-void">Voided: {payment.void_reason}</p>}
      <p className="doc-note">Thank you for trusting {clinic?.name} with your pet’s care.</p>
      {clinic?.invoice_footer && <p className="doc-note doc-footer">{clinic.invoice_footer}</p>}
    </article>
  );
}

/** Load one invoice with everything the documents need. `supabase` is passed in. */
export async function loadClinicInvoice(supabase, invoiceId) {
  const [inv, items, pays, bal] = await Promise.all([
    supabase.from('clinic_invoices').select('*, pets(name)').eq('id', invoiceId).maybeSingle(),
    supabase.from('clinic_invoice_items').select('*').eq('invoice_id', invoiceId).order('position'),
    supabase.from('clinic_payments').select('*').eq('invoice_id', invoiceId).order('created_at'),
    supabase.from('clinic_invoice_balances').select('*').eq('id', invoiceId).maybeSingle(),
  ]);
  if (!inv.data) return { error: inv.error?.message ?? 'Invoice not found.' };
  const header = await supabase.rpc('clinic_billing_header', { p_clinic_id: inv.data.clinic_id });
  return { invoice: inv.data, items: items.data ?? [], payments: pays.data ?? [], balance: bal.data, clinic: header.data?.[0] ?? null, error: '' };
}
