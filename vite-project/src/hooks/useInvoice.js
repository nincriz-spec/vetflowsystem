import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../supabase.js';

// Loads one VETFLOW subscription invoice with its items, payments and balance.
// Row Level Security decides who may read it: platform admins, or the
// clinic's own owners and administrators.
export default function useInvoice(invoiceId) {
  const [state, setState] = useState({ loading: true, error: '', invoice: null, items: [], payments: [], balance: null });

  const load = useCallback(async () => {
    const [inv, items, pays, bal] = await Promise.all([
      supabase.from('platform_invoices').select('*').eq('id', invoiceId).maybeSingle(),
      supabase.from('platform_invoice_items').select('*').eq('invoice_id', invoiceId).order('position'),
      supabase.from('platform_payments').select('*').eq('invoice_id', invoiceId).order('recorded_at'),
      supabase.from('platform_invoice_balances').select('*').eq('id', invoiceId).maybeSingle(),
    ]);
    const err = inv.error ?? items.error ?? pays.error ?? bal.error;
    setState({
      loading: false,
      error: err ? err.message : inv.data ? '' : 'Invoice not found.',
      invoice: inv.data,
      items: items.data ?? [],
      payments: pays.data ?? [],
      balance: bal.data,
    });
  }, [invoiceId]);

  useEffect(() => { load(); }, [load]);

  return { ...state, reload: load };
}
