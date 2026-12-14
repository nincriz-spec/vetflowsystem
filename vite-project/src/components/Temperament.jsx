export const TEMPERAMENTS = {
  calm: ['😺', 'Calm'],
  nervous: ['😿', 'Nervous'],
  shy: ['🙈', 'Shy'],
  bites: ['⚠️', 'Bites'],
};

/** A small sticker showing how a pet behaves at the clinic. */
export default function Temperament({ value, className = '' }) {
  const t = TEMPERAMENTS[value];
  if (!t) return null;
  return <span className={`temper temper-${value} ${className}`} title={`Temperament: ${t[1]}`}><span aria-hidden="true">{t[0]}</span> {t[1]}</span>;
}
