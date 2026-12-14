import { useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';

// Pages where the animals never appear: money and documents stay calm.
const QUIET = ['/clinic/billing', '/clinic/invoices', '/clinic/subscription'];
const PERCH = '.app-main .panel, .app-main .stat-strip > *, .app-main .today-chip, .app-main .card';

const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const rand = (a, b) => a + Math.random() * (b - a);

/** Visible boxes on the page the animals can land on (viewport coordinates). */
function perches() {
  const top = 70; const bottom = window.innerHeight - 20;
  return [...document.querySelectorAll(PERCH)]
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 140 && r.top > top && r.top < bottom - 40);
}

function busy() {
  return document.hidden || document.querySelector('.modal-backdrop, [role="dialog"], .modal');
}

/**
 * A little bird and a bunny that visit now and then: the bird swoops down and
 * perches on the page's boxes, the bunny hops across their tops. They can't be
 * clicked, never show on billing or documents, and wait while a dialog is open.
 */
export default function RoamingPets({ enabled = true }) {
  const bird = useRef(null);
  const bunny = useRef(null);
  const location = useLocation();
  const quiet = QUIET.some((p) => location.pathname.startsWith(p));
  const live = useRef(true);

  useEffect(() => {
    if (!enabled || quiet) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    live.current = true;
    let turn = Math.random() < 0.5 ? 'bird' : 'bunny';

    function place(el, x, y, face) {
      el.style.transform = `translate(${x - el.offsetWidth / 2}px, ${y - el.offsetHeight}px)`;
      el.firstChild.style.transform = `scaleX(${face})`;
    }
    // Move along points [{x, y, ms, arc, rest}] with a curve between them.
    async function run(el, pts, onMove) {
      el.style.opacity = '1';
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1]; const b = pts[i];
        const face = b.x < a.x ? 1 : -1;
        const t0 = performance.now();
        await new Promise((done) => {
          function step(now) {
            if (!live.current) { done(); return; }
            if (busy()) { el.style.opacity = '0'; }
            const u = Math.min(1, (now - t0) / b.ms);
            const x = a.x + (b.x - a.x) * u;
            const y = a.y + (b.y - a.y) * u - Math.sin(Math.PI * u) * (b.arc ?? 0);
            place(el, x, y, face);
            onMove?.(u < 1);
            if (u < 1) requestAnimationFrame(step); else done();
          }
          requestAnimationFrame(step);
        });
        if (b.rest) { onMove?.(false); await sleep(b.rest); }
        if (!live.current) break;
      }
      el.style.opacity = '0';
    }

    async function birdTrip() {
      const ps = perches(); if (!ps.length) return;
      const W = window.innerWidth;
      const picks = ps.sort(() => Math.random() - 0.5).slice(0, 2);
      const pts = [{ x: W + 60, y: rand(70, 140) }];
      picks.forEach((r) => pts.push({ x: rand(r.left + 40, r.right - 40), y: r.top + 2, ms: 1700, arc: -rand(40, 110), rest: rand(1400, 2400) }));
      pts.push({ x: -80, y: rand(60, 160), ms: 2000, arc: rand(40, 90) });
      const el = bird.current;
      await run(el, pts, (moving) => el.classList.toggle('flap', moving));
    }

    async function bunnyTrip() {
      const ps = perches(); if (!ps.length) return;
      const W = window.innerWidth; const H = window.innerHeight;
      const r = ps.sort((a, b) => a.top - b.top)[Math.floor(Math.random() * Math.min(ps.length, 3))];
      const pts = [{ x: -60, y: H }, { x: r.left + 40, y: r.top + 2, ms: 900, arc: 80 }];
      const hops = Math.max(2, Math.floor((r.width - 80) / 120));
      for (let k = 1; k <= hops; k++) pts.push({ x: r.left + 40 + ((r.width - 80) * k) / hops, y: r.top + 2, ms: 420, arc: 24, rest: k === Math.ceil(hops / 2) ? 700 : 0 });
      pts.push({ x: W + 70, y: H, ms: 1000, arc: 70 });
      await run(bunny.current, pts);
    }

    (async () => {
      await sleep(rand(8000, 15000));
      while (live.current) {
        if (!busy()) {
          if (turn === 'bird') await birdTrip(); else await bunnyTrip();
          turn = turn === 'bird' ? 'bunny' : 'bird';
        }
        await sleep(rand(35000, 70000));
      }
    })();
    return () => { live.current = false; };
  }, [enabled, quiet]);

  if (!enabled || quiet) return null;
  return (
    <div className="roam no-print" aria-hidden="true">
      <div className="roam-sprite roam-bird" ref={bird}>
        <svg viewBox="0 0 50 40">
          <path d="M22 20 10 8l16 8z" fill="#f4c542" />
          <ellipse cx="26" cy="22" rx="12" ry="8" fill="#f8d35a" />
          <circle cx="14" cy="18" r="6.5" fill="#f8d35a" /><circle cx="12" cy="17" r="1.4" fill="#222" />
          <path d="M8 18 3 19.5 8 21z" fill="#e88b2d" /><path d="M37 22l9-4-3 6z" fill="#e0b13a" />
          <path className="roam-wing" d="M24 20 34 4 32 20z" fill="#e8b93a" />
        </svg>
      </div>
      <div className="roam-sprite roam-bunny" ref={bunny}>
        <svg viewBox="0 0 60 50">
          <ellipse cx="32" cy="34" rx="16" ry="12" fill="#b98d6a" />
          <ellipse cx="30" cy="38" rx="9" ry="5" fill="#ecdccb" />
          <ellipse cx="17" cy="26" rx="10" ry="9" fill="#b98d6a" />
          <path d="M13 19c-2-10 0-17 3-17s3 8 2 16zM19 19c1-10 4-16 7-15s0 9-3 16z" fill="#b98d6a" />
          <path d="M15 16c-1-6 0-11 1.5-11S18 11 17.5 16z" fill="#f2b8c6" />
          <circle cx="13" cy="25" r="1.6" fill="#222" /><circle cx="8.5" cy="28" r="1.4" fill="#e98aa0" />
          <circle cx="48" cy="32" r="4.5" fill="#fff" /><ellipse cx="38" cy="45" rx="7" ry="3" fill="#9c7556" />
        </svg>
      </div>
    </div>
  );
}
