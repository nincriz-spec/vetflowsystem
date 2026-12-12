import { BRAND } from '../brand.js';
// Shown when the Supabase keys are missing, instead of a blank screen.
export default function SetupNeeded() {
  return (
    <div className="notice-page standalone">
      <h1>Connect {BRAND.product} to Supabase</h1>
      <p>The app can't find its Supabase settings.</p>
      <ol className="setup-steps">
        <li>Copy <code>.env.example</code> to <code>.env.local</code> in the project folder.</li>
        <li>Paste your project URL and publishable (anon) key from Supabase → Project Settings → API.</li>
        <li>Stop and restart <code>npm run dev</code>.</li>
      </ol>
      <p className="muted small">On Vercel, add the same two values under Project Settings → Environment Variables, then redeploy.</p>
    </div>
  );
}
