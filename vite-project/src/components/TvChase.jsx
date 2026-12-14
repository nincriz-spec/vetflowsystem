import { useEffect, useRef } from 'react';

// Waypoint path: [{x, y, t, mode, h}]; modes walk | hop (arc) | bob (scurry).
function makePath(pts) {
  return (t) => {
    if (t <= pts[0].t) return { ...pts[0], moving: false, dx: 0 };
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]; const b = pts[i + 1];
      if (t <= b.t) {
        const u = (t - a.t) / (b.t - a.t || 1);
        let y = a.y + (b.y - a.y) * u;
        if (b.mode === 'hop') y -= Math.sin(Math.PI * u) * (b.h ?? 30);
        if (b.mode === 'bob') y -= Math.abs(Math.sin(u * Math.PI * 6)) * 3;
        return { x: a.x + (b.x - a.x) * u, y, moving: !(a.x === b.x && a.y === b.y), dx: b.x - a.x };
      }
    }
    const l = pts[pts.length - 1];
    return { x: l.x, y: l.y, moving: false, dx: 0 };
  };
}
const go = (arr, to, dur, mode, h) => { const l = arr[arr.length - 1]; arr.push({ x: to.x, y: to.y, t: l.t + dur, mode, h }); };
const wait = (arr, d) => { const l = arr[arr.length - 1]; arr.push({ x: l.x, y: l.y, t: l.t + d }); };

function place(el, x, y, flip, extra = '') {
  el.style.transform = `translate(${x - el.offsetWidth / 2}px, ${y - el.offsetHeight}px)`;
  el.firstChild.style.transform = `scaleX(${flip})${extra}`;
}

/**
 * Tala the cat chases a mouse across the TV screen: over the queue cards,
 * down onto the numbers, then a pounce; the mouse always escapes into its hole.
 * Repeats with a pause between rounds. Purely decorative.
 */
export default function TvChase({ hat = false }) {
  const mouse = useRef(null); const cat = useRef(null); const cheese = useRef(null);
  const hole = useRef(null); const stars = useRef(null); const q = useRef(null);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined;
    let raf = 0; let stop = false; let round = null; let started = 0;

    function plan() {
      const W = window.innerWidth;
      const H = hole.current.getBoundingClientRect();
      const F = H.bottom; // floor line
      const cards = [...document.querySelectorAll('.qd-card')].map((e) => e.getBoundingClientRect());
      const chips = [...document.querySelectorAll('.qd-chip')].map((e) => e.getBoundingClientRect());
      const cx = W * 0.52;
      const m = [{ x: W + 50, y: F, t: 0 }];
      if (cards.length) {
        const last = cards[cards.length - 1]; const first = cards[0];
        go(m, { x: last.right - 70, y: F }, 1.0, 'bob');
        go(m, { x: last.right - 90, y: last.top + 1 }, 0.55, 'hop', 70);
        go(m, { x: first.left + 110, y: first.top + 1 }, Math.max(1.4, (last.right - first.left) / 700), 'bob');
      }
      if (chips.length) {
        const c0 = chips[0]; const cl = chips[chips.length - 1];
        go(m, { x: c0.left + 30, y: c0.top + 1 }, 0.7, 'hop', 60);
        go(m, { x: cl.right - 20, y: cl.top + 1 }, Math.max(0.5, (cl.right - c0.left) / 600), 'bob');
        go(m, { x: cl.right + 60, y: F }, 0.6, 'hop', 40);
      }
      go(m, { x: cx, y: F }, 1.1, 'bob');
      const arrive = m[m.length - 1].t;
      wait(m, 4.6);
      const caught = arrive + 3.0;
      go(m, { x: H.left + H.width / 2, y: F }, 1.0, 'bob');
      wait(m, 3.4);
      cheese.current.style.left = `${cx + 20}px`;
      cheese.current.style.top = `${F - 26}px`;
      return { mouse: makePath(m), arrive, caught, end: m[m.length - 1].t, cx, F, hole: H };
    }

    const LAG = 1.4;
    function catAt(r, t) {
      const stopX = r.cx - 230;
      if (t < LAG + r.arrive - 0.6) {
        const p = r.mouse(Math.max(0, t - LAG));
        return { ...p, x: t - LAG > r.arrive - 1.2 ? Math.min(p.x, stopX) : p.x, state: 'chase' };
      }
      if (t < r.caught - 0.4) return { x: stopX, y: r.F, dx: 1, state: t > r.caught - 1.6 ? 'wiggle' : 'crouch' };
      if (t < r.caught + 0.2) {
        const u = (t - (r.caught - 0.4)) / 0.6;
        return { x: stopX + (r.cx - 30 - stopX) * u, y: r.F - Math.sin(Math.PI * u) * 110, dx: 1, state: 'jump' };
      }
      if (t < r.end - 1.2) return { x: r.cx - 30, y: r.F, dx: 1, state: t < r.caught + 1.2 ? 'proud' : 'puzzled' };
      return { x: r.cx - 30, y: r.F, dx: 1, state: 'gone' };
    }

    function frame(now) {
      if (stop) return;
      if (!round) { round = plan(); started = now; }
      const t = (now - started) / 1000;
      const r = round;
      const mo = mouse.current; const ca = cat.current;
      if (t > r.end + 14) { round = null; raf = requestAnimationFrame(frame); return; } // pause between rounds
      const active = t <= r.end;
      const p = r.mouse(Math.min(t, r.end));
      place(mo, p.x, p.y, p.dx < 0 ? 1 : -1);
      const hidden = !active || (t > r.caught + 0.15 && t < r.caught + 1.2) || t > r.caught + 3.3;
      mo.style.opacity = hidden ? 0 : 1;
      mo.classList.toggle('run', p.moving);
      cheese.current.style.opacity = active && !(t > r.caught + 0.1) ? 1 : 0;
      const c = catAt(r, Math.min(t, r.end));
      const low = c.state === 'crouch' || c.state === 'wiggle' || c.state === 'chase';
      place(ca, c.x, c.y, c.dx < 0 ? -1 : 1, ` scaleY(${low ? 0.84 : 1})`);
      ca.style.opacity = !active || c.state === 'gone' ? 0 : 1;
      ca.classList.toggle('walk', c.state === 'chase' && c.dx !== 0);
      ca.classList.toggle('wiggle', c.state === 'wiggle');
      ca.classList.toggle('proud', c.state === 'proud');
      stars.current.style.opacity = t > r.caught + 0.2 && t < r.caught + 1.2 ? 1 : 0;
      stars.current.style.transform = `translate(${r.cx + 40}px, ${r.F - 150}px)`;
      q.current.style.opacity = c.state === 'puzzled' && active ? 1 : 0;
      q.current.style.transform = `translate(${r.cx + 20}px, ${r.F - 200}px)`;
      raf = requestAnimationFrame(frame);
    }
    const t0 = setTimeout(() => { raf = requestAnimationFrame(frame); }, 3000);
    const onResize = () => { round = null; };
    window.addEventListener('resize', onResize);
    return () => { stop = true; clearTimeout(t0); cancelAnimationFrame(raf); window.removeEventListener('resize', onResize); };
  }, []);

  return (
    <div className="chase" aria-hidden="true">
      <div className="chase-floor" />
      <div className="chase-hole" ref={hole} />
      <svg className="chase-cheese" ref={cheese} viewBox="0 0 40 30"><path d="M2 28 2 14 36 4 38 28z" fill="#f6c33a" /><circle cx="14" cy="20" r="3" fill="#d9a421" /><circle cx="27" cy="16" r="2.4" fill="#d9a421" /></svg>
      <div className="chase-sprite chase-mouse" ref={mouse}>
        <svg viewBox="0 0 70 40" style={{ overflow: 'visible' }}>
          <g className="bob">
            <path d="M54 30q14 2 14-10" stroke="#c9b8ad" strokeWidth="2.4" fill="none" strokeLinecap="round" />
            <ellipse cx="36" cy="27" rx="20" ry="12" fill="#bfb1a8" />
            <circle cx="17" cy="22" r="10" fill="#c9bcb3" /><circle cx="20" cy="12" r="7" fill="#c9bcb3" /><circle cx="20" cy="12" r="4" fill="#f2b8c6" />
            <circle cx="11" cy="21" r="1.8" fill="#222" /><circle cx="7.5" cy="25" r="2" fill="#e98aa0" />
            <ellipse cx="28" cy="38" rx="5" ry="2" fill="#a99a90" /><ellipse cx="44" cy="38" rx="5" ry="2" fill="#a99a90" />
          </g>
        </svg>
      </div>
      <div className="chase-sprite chase-cat" ref={cat}>
        <svg viewBox="0 0 200 110" style={{ overflow: 'visible', transformOrigin: '50% 100%' }}>
          <g className="body">
            <path className="tail" d="M32 70Q4 66 8 36Q10 22 20 26" stroke="#E59A52" strokeWidth="10" fill="none" strokeLinecap="round" />
            <ellipse cx="88" cy="74" rx="58" ry="26" fill="#E59A52" />
            <path d="M58 60q6 8 0 16M80 52q6 10 0 20M102 52q6 10 0 20" stroke="#C97A3A" strokeWidth="5" fill="none" strokeLinecap="round" />
            <g className="legs"><ellipse cx="54" cy="100" rx="10" ry="6" fill="#d98a45" /><ellipse cx="120" cy="100" rx="10" ry="6" fill="#d98a45" /></g>
            <path d="M136 46 142 20 158 38zM164 38 178 18 182 46z" fill="#E59A52" /><path d="M141 40 144 27 152 37z" fill="#F6C9A8" />
            <circle cx="160" cy="62" r="27" fill="#E59A52" />
            <g className="open"><ellipse cx="152" cy="58" rx="4" ry="5.5" fill="#2B211C" /><ellipse cx="171" cy="58" rx="4" ry="5.5" fill="#2B211C" /><circle cx="153.5" cy="56" r="1.4" fill="#fff" /><circle cx="172.5" cy="56" r="1.4" fill="#fff" /></g>
            <path className="shut" d="M147 58q5-4 10 0M166 58q5-4 10 0" stroke="#2B211C" strokeWidth="3" fill="none" strokeLinecap="round" />
            <path d="M160 68h6l-3 3z" fill="#D9707A" />
            <path d="M163 71q-3 4-7 2M163 71q3 4 7 2" stroke="#8a4b26" strokeWidth="1.6" fill="none" />
            <path d="M146 68h-16M178 68h16M146 72l-15 4M178 72l15 4" stroke="#fff" strokeWidth="1.2" opacity=".7" />
            <ellipse cx="160" cy="100" rx="11" ry="6" fill="#d98a45" />
            {hat && (
              <g transform="translate(118 -2) rotate(14)">
                <path d="M14 40q22-44 56-8l-5 10q-22-16-51 6z" fill="#d63b3b" />
                <path d="M66 30q16-12 20 8" stroke="#d63b3b" strokeWidth="9" fill="none" strokeLinecap="round" />
                <circle cx="88" cy="40" r="7" fill="#fff" />
                <rect x="10" y="36" width="64" height="11" rx="5.5" fill="#fff" transform="rotate(-8 42 41)" />
              </g>
            )}
          </g>
        </svg>
      </div>
      <div className="chase-fx chase-stars" ref={stars}>💫</div>
      <div className="chase-fx chase-q" ref={q}>?</div>
    </div>
  );
}
