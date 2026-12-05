import { useParams } from 'react-router-dom';
import { InvoiceDocument, ReceiptDocument } from '../components/BillingDocument.jsx';
import Loading from '../components/Loading.jsx';
import useInvoice from '../hooks/useInvoice.js';

/**
 * Full-page invoice or receipt for printing or saving as PDF
 * (the browser's print dialog → "Save as PDF").
 * Routes: /print/invoice/:invoiceId and /print/invoice/:invoiceId/receipt/:paymentId
 */
export default function BillingPrint() {
  const { invoiceId, paymentId } = useParams();
  const { loading, error, invoice, items, payments, balance } = useInvoice(invoiceId);

  if (loading) return <Loading />;
  if (error) return <div className="notice-page standalone"><h1>Not available</h1><p>{error}</p></div>;

  const payment = paymentId ? payments.find((p) => p.id === paymentId) : null;
  if (paymentId && !payment) return <div className="notice-page standalone"><h1>Receipt not found</h1></div>;

  return (
    <div className="print-page">
      <div className="print-bar no-print">
        <button type="button" className="btn btn-ghost" onClick={() => window.history.back()}>Back</button>
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>Print or save as PDF</button>
      </div>
      {payment
        ? <ReceiptDocument invoice={invoice} payment={payment} balance={balance} />
        : <InvoiceDocument invoice={invoice} items={items} payments={payments} balance={balance} />}
    </div>
  );
}
