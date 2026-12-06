import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ClinicInvoiceDoc, ClinicReceiptDoc, loadClinicInvoice } from '../components/ClinicBillingDocs.jsx';
import Loading from '../components/Loading.jsx';
import { supabase } from '../supabase.js';

/** Clinic invoice or receipt on its own page, to print or save as PDF. */
export default function ClinicBillingPrint() {
  const { invoiceId, paymentId } = useParams();
  const [d, setD] = useState(null);
  useEffect(() => { loadClinicInvoice(supabase, invoiceId).then(setD); }, [invoiceId]);

  if (!d) return <Loading />;
  if (d.error) return <div className="notice-page standalone"><h1>Not available</h1><p>{d.error}</p></div>;
  const payment = paymentId ? d.payments.find((p) => p.id === paymentId) : null;
  if (paymentId && !payment) return <div className="notice-page standalone"><h1>Receipt not found</h1></div>;

  return (
    <div className="print-page">
      <div className="print-bar no-print">
        <button type="button" className="btn btn-ghost" onClick={() => window.close()}>Close</button>
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>Print or save as PDF</button>
      </div>
      {payment
        ? <ClinicReceiptDoc clinic={d.clinic} invoice={d.invoice} payment={payment} balance={d.balance} />
        : <ClinicInvoiceDoc {...d} petName={d.invoice.pets?.name} />}
    </div>
  );
}
