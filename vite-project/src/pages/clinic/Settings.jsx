import { useEffect, useState } from 'react';
import { Navigate, useOutletContext } from 'react-router-dom';
import Loading from '../../components/Loading.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { supabase } from '../../supabase.js';
import Closures from '../../components/clinic/Closures.jsx';

const FIELDS = ['name', 'email', 'phone', 'address', 'timezone', 'booking_note', 'logo_url', 'invoice_prefix', 'receipt_prefix', 'tin', 'invoice_footer'];

export default function ClinicSettings() {
  const { clinicId, canManage } = useOutletContext();
  const { refresh } = useAuth();
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [anim, setAnim] = useState(null);
  const [tv, setTv] = useState(null);
  const [tvMsg, setTvMsg] = useState('');

  useEffect(() => {
    supabase.from('clinics').select(FIELDS.join(', ')).eq('id', clinicId).single()
      .then(({ data, error: err }) => {
        if (err) setError(err.message);
        setForm(Object.fromEntries(FIELDS.map((f) => [f, data?.[f] ?? ''])));
      });
    supabase.from('clinics').select('animations_on, website_url, queue_self_join, work_start, work_end, tv_spotlight_name, tv_spotlight_species, tv_spotlight_message, tv_tips, tv_voice, tv_animations').eq('id', clinicId).single().then(({ data }) => {
      setAnim(data?.animations_on ?? true);
      setTv({ name: data?.tv_spotlight_name ?? '', species: data?.tv_spotlight_species ?? 'dog', message: data?.tv_spotlight_message ?? '', tips: data?.tv_tips ?? '', voice: data?.tv_voice ?? true, animations: data?.tv_animations ?? true, website: data?.website_url ?? '', selfJoin: data?.queue_self_join ?? false, start: (data?.work_start ?? '08:00').slice(0, 5), end: (data?.work_end ?? '17:00').slice(0, 5) });
    });
  }, [clinicId]);

  if (!canManage) return <Navigate to="/clinic" replace />;
  if (!form) return <Loading />;

  const set = (key) => (e) => { setSaved(false); setForm({ ...form, [key]: e.target.value }); };

  async function save(e) {
    e.preventDefault();
    if (form.name.trim().length < 2) { setError('Enter the clinic name.'); return; }
    setBusy(true); setError('');
    const changes = Object.fromEntries(FIELDS.map((f) => [f, form[f].trim() || null]));
    changes.name = form.name.trim();
    changes.timezone = changes.timezone || 'Asia/Manila';
    changes.invoice_prefix = changes.invoice_prefix || 'INV';
    changes.receipt_prefix = changes.receipt_prefix || 'OR';
    if (changes.invoice_prefix.length < 2 || changes.receipt_prefix.length < 2) { setBusy(false); setError('Number prefixes need 2 to 8 letters or digits.'); return; }
    const { error: err } = await supabase.from('clinics').update(changes).eq('id', clinicId);
    if (!err) {
      await supabase.rpc('log_event', { p_clinic_id: clinicId, p_action: 'clinic.updated', p_entity_type: 'clinic', p_entity_id: clinicId });
      await refresh();
    }
    setBusy(false);
    if (err) setError(err.message);
    else setSaved(true);
  }

  async function saveTv(e) {
    e.preventDefault();
    setTvMsg('');
    const site = tv.website.trim().replace(/\/$/, '');
    if (site && !/^https:\/\/\S+$/.test(site)) { setTvMsg('The website address must start with https://'); return; }
    const { error: err } = await supabase.from('clinics').update({
      website_url: site || null, queue_self_join: tv.selfJoin, work_start: tv.start, work_end: tv.end,
      tv_spotlight_name: tv.name.trim() || null, tv_spotlight_species: tv.species, tv_spotlight_message: tv.message.trim() || null,
      tv_tips: tv.tips.trim() || null, tv_voice: tv.voice, tv_animations: tv.animations,
    }).eq('id', clinicId);
    setTvMsg(err ? err.message : 'Saved. The TV updates within a few seconds.');
  }

  async function toggleAnim() {
    const next = !anim;
    setAnim(next);
    const { error: err } = await supabase.from('clinics').update({ animations_on: next }).eq('id', clinicId);
    if (err) { setAnim(!next); setError(err.message); return; }
    window.dispatchEvent(new CustomEvent('cn:look', { detail: { animations_on: next } }));
  }

  return (
    <div className="page narrow">
      <header className="page-header">
        <div>
          <h1>Clinic settings</h1>
          <p className="muted">These details appear on invoices, receipts and the clinic website.</p>
        </div>
      </header>
      <form className="panel form" onSubmit={save}>
        <label className="field"><span>Clinic name</span><input required value={form.name} onChange={set('name')} /></label>
        <div className="field-row">
          <label className="field"><span>Email</span><input type="email" value={form.email} onChange={set('email')} /></label>
          <label className="field"><span>Phone</span><input type="tel" value={form.phone} onChange={set('phone')} /></label>
        </div>
        <label className="field"><span>Address</span><textarea rows={2} value={form.address} onChange={set('address')} /></label>
        <label className="field"><span>Time zone</span>
          <select value={form.timezone} onChange={set('timezone')}>
            <option value="Asia/Manila">Philippines (Asia/Manila)</option>
            <option value="Asia/Singapore">Singapore (Asia/Singapore)</option>
          </select>
        </label>
        <h2 className="form-section">Clinic website</h2>
        <label className="field"><span>Logo link <em>(optional)</em></span><input type="url" value={form.logo_url} onChange={set('logo_url')} placeholder="https://…/logo.png" /><small className="muted">Shown on the staff login page with “Powered by CN”. Must start with https://.</small></label>
        <label className="field"><span>Note shown on the website’s booking page <em>(optional)</em></span><input value={form.booking_note} onChange={set('booking_note')} maxLength={500} placeholder="For emergencies, call 0917 555 0142 instead." /></label>
        <h2 className="form-section">Invoices and receipts</h2>
        <div className="field-row">
          <label className="field"><span>Invoice number prefix</span><input value={form.invoice_prefix} onChange={(e) => setForm({ ...form, invoice_prefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) })} placeholder="INV" /></label>
          <label className="field"><span>Receipt number prefix</span><input value={form.receipt_prefix} onChange={(e) => setForm({ ...form, receipt_prefix: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) })} placeholder="OR" /></label>
          <label className="field"><span>TIN <em>(optional)</em></span><input value={form.tin} onChange={set('tin')} maxLength={30} /></label>
        </div>
        <label className="field"><span>Footer printed on invoices and receipts <em>(optional)</em></span><input value={form.invoice_footer} onChange={set('invoice_footer')} maxLength={500} placeholder="Thank you! GCash 0917 555 0142 · BDO 0012-3456-7890" /></label>
        <p className="muted small">Numbers look like {(form.invoice_prefix || 'INV')}-{new Date().getFullYear()}-00001 and restart each year.</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        {saved && <p className="form-success" role="status">Saved.</p>}
        <div><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></div>
      </form>

      <Closures clinicId={clinicId} />

      <section className="panel fun-panel">
        <div>
          <h2>Fun touches</h2>
          <p className="muted small">A little bird and a bunny visit the staff screens now and then. They never appear on invoices, receipts, certificates or printouts, and wait while a form is open.</p>
        </div>
        <label className="switch">
          <input type="checkbox" checked={anim ?? true} disabled={anim === null} onChange={toggleAnim} />
          <span className="switch-track" aria-hidden="true" />
          <span>{anim === false ? 'Animations off' : 'Animations on'}</span>
        </label>
      </section>

      {tv && (
        <form className="panel form tv-panel" onSubmit={saveTv}>
          <h2>TV screen and door QR</h2>
          <p className="muted small">Open it from the Walk-in queue page. Changes show on the TV within a few seconds.</p>
          <h3 className="form-section">Clinic website and QR codes</h3>
          <label className="field"><span>Clinic website address</span><input type="url" value={tv.website} onChange={(e) => setTv({ ...tv, website: e.target.value })} placeholder="https://crizelspetclinic.com" /><small className="muted">Used for the door QR poster and lost-pet tags. Use the clinic’s permanent address so printed codes keep working.</small></label>
          <label className="check"><input type="checkbox" checked={tv.selfJoin} onChange={(e) => setTv({ ...tv, selfJoin: e.target.checked })} /><span>Let walk-ins join the queue by scanning the door QR</span></label>
          <div className="field-row">
            <label className="field"><span>Opens</span><input type="time" value={tv.start} onChange={(e) => setTv({ ...tv, start: e.target.value })} /></label>
            <label className="field"><span>Closes</span><input type="time" value={tv.end} onChange={(e) => setTv({ ...tv, end: e.target.value })} /></label>
          </div>
          <p className="muted small">Phone check-in only works between these times. They’re also the staff work hours used for attendance.</p>
          <p className="small"><a href="/print/door-qr" target="_blank" rel="noreferrer">Print the door QR poster</a></p>
          <h3 className="form-section">Pet of the week</h3>
          <p className="muted small">Shows on the waiting-room TV and on your website. Ask the owner first, and leave the name empty to hide it.</p>
          <div className="field-row">
            <label className="field"><span>Pet’s name <em>(leave empty to hide)</em></span><input value={tv.name} maxLength={60} onChange={(e) => setTv({ ...tv, name: e.target.value })} placeholder="Bruno" /></label>
            <label className="field"><span>Animal</span>
              <select value={tv.species} onChange={(e) => setTv({ ...tv, species: e.target.value })}>
                {[['dog', 'Dog'], ['cat', 'Cat'], ['rabbit', 'Rabbit'], ['bird', 'Bird'], ['hamster', 'Hamster'], ['other', 'Other']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
          </div>
          <label className="field"><span>Message</span><input value={tv.message} maxLength={120} onChange={(e) => setTv({ ...tv, message: e.target.value })} placeholder="Get well soon, Bruno! 💛" /></label>
          <p className="muted small">Ask the owner first before showing their pet on the TV.</p>
          <h3 className="form-section">Tips and promos</h3>
          <label className="field"><span>One per line; they take turns every few seconds</span>
            <textarea rows={4} value={tv.tips} maxLength={2000} onChange={(e) => setTv({ ...tv, tips: e.target.value })} placeholder={'🎄 December treat: free nail trim with any dental check-up.\n💡 Did you know? Cats sleep up to 15 hours a day.'} />
          </label>
          <label className="check"><input type="checkbox" checked={tv.voice} onChange={(e) => setTv({ ...tv, voice: e.target.checked })} /><span>Call numbers out loud (“Number 12, Kiko, please go to Dr. Wilson”)</span></label>
          <label className="check"><input type="checkbox" checked={tv.animations} onChange={(e) => setTv({ ...tv, animations: e.target.checked })} /><span>Show Tala chasing the mouse</span></label>
          {tvMsg && <p className={tvMsg.startsWith('Saved') ? 'form-success' : 'form-error'} role="status">{tvMsg}</p>}
          <div className="form-actions"><button type="submit" className="btn btn-primary">Save TV settings</button></div>
        </form>
      )}
    </div>
  );
}
