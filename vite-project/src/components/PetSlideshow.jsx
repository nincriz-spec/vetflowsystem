import { useEffect, useRef, useState } from 'react';
import { SCENES } from './PetScenes.jsx';

const INTERVAL = 6000;

/** Full-height slideshow of pets being cared for. Pauses on hover and focus. */
export default function PetSlideshow({ slides }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [broken, setBroken] = useState({});
  const still = useRef(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    if (paused || still.current || slides.length < 2) return undefined;
    const t = setTimeout(() => setI((n) => (n + 1) % slides.length), INTERVAL);
    return () => clearTimeout(t);
  }, [i, paused, slides.length]);

  return (
    <section
      className="pet-show"
      aria-roledescription="carousel"
      aria-label="Pet care at your clinic"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {slides.map((s, n) => {
        const Scene = SCENES[s.scene] ?? SCENES.checkup;
        return (
          <div key={s.title} className={`pet-slide${n === i ? ' on' : ''}`} aria-hidden={n !== i} role="group" aria-roledescription="slide" aria-label={`${n + 1} of ${slides.length}`}>
            {s.image && !broken[n]
              ? <img src={s.image} alt="" onError={() => setBroken((b) => ({ ...b, [n]: true }))} />
              : <Scene />}
          </div>
        );
      })}
      <div className="pet-caption" aria-live={paused ? 'polite' : 'off'}>
        <h2 key={`t${i}`}>{slides[i].title}</h2>
        <p key={`p${i}`}>{slides[i].text}</p>
        <div className="pet-dots">
          {slides.map((s, n) => (
            <button
              key={s.title}
              type="button"
              className={n === i ? 'on' : ''}
              aria-label={`Show slide ${n + 1}: ${s.title}`}
              aria-current={n === i}
              onClick={() => setI(n)}
            >
              {n === i && !paused && !still.current && <span style={{ animationDuration: `${INTERVAL}ms` }} />}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
