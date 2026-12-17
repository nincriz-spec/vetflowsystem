import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../supabase.js';

/** Client ratings from the website over the last 30 days. */
export default function RatingsCard({ clinicId }) {
  const [d, setD] = useState(null);
  const load = useCallback(() => {
    const since = new Date(Date.now() - 30 * 864e5).toISOString();
    supabase.from('visit_ratings').select('id, stars, comment, share_ok, hidden, created_at, pets(name)').eq('clinic_id', clinicId).gte('created_at', since).order('created_at', { ascending: false }).limit(50)
      .then(({ data }) => setD(data ?? []));
  }, [clinicId]);
  useEffect(() => { load(); }, [load]);
  async function toggleHidden(r) {
    await supabase.from('visit_ratings').update({ hidden: !r.hidden }).eq('id', r.id);
    load();
  }
  if (!d || !d.length) return null;
  const avg = d.reduce((t, r) => t + r.stars, 0) / d.length;
  const comments = d.filter((r) => r.comment).slice(0, 3);
  return (
    <section className="panel ratings-card">
      <div className="panel-head"><h2>Client ratings</h2><span className="muted small">last 30 days</span></div>
      <p className="rating-big"><strong>{avg.toFixed(1)}</strong> <span className="stars" aria-hidden="true">{'★'.repeat(Math.round(avg))}{'☆'.repeat(5 - Math.round(avg))}</span> <span className="muted small">{d.length} rating{d.length === 1 ? '' : 's'}</span></p>
      {comments.map((c) => (
        <p key={c.id} className="rating-quote">“{c.comment}” <span className="muted small">· {c.pets?.name}’s family</span>
          {c.share_ok && c.stars >= 4 && (
            <> {c.hidden ? <span className="st">Hidden from website</span> : <span className="st st-done">On website</span>}
              {' '}<button type="button" className="link-btn small" onClick={() => toggleHidden(c)}>{c.hidden ? 'Show' : 'Hide'}</button></>
          )}
        </p>
      ))}
    </section>
  );
}
