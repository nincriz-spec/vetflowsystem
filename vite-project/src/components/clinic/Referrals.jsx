import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../supabase.js';

/** On a client's page: friends they invited, and who invited them. */
export default function Referrals({ customerId }) {
  const [rows, setRows] = useState([]);
  const load = useCallback(async () => {
    const { data } = await supabase.from('referrals').select('id, reward_used_at, created_at, referrer:customers!referrals_referrer_id_fkey(id, full_name), referred:customers!referrals_referred_id_fkey(id, full_name)')
      .or(`referrer_id.eq.${customerId},referred_id.eq.${customerId}`);
    setRows(data ?? []);
  }, [customerId]);
  useEffect(() => { load(); }, [load]);
  if (!rows.length) return null;
  async function used(r) { await supabase.rpc('use_referral_reward', { p_id: r.id }); load(); }
  return (
    <section className="panel">
      <div className="panel-head"><h2>Invite a friend</h2></div>
      <ul className="tq-list">
        {rows.map((r) => (
          <li key={r.id}>
            <span>{r.referrer.id === customerId ? <>Invited <strong>{r.referred.full_name}</strong></> : <>Invited by <strong>{r.referrer.full_name}</strong></>}</span>
            {r.reward_used_at ? <span className="st st-done">Reward used</span> : <button type="button" className="btn btn-sm" onClick={() => used(r)}>Mark reward used</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
