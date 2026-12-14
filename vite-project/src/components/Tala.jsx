/**
 * Tala, the clinic mascot: an orange cat. Poses: wave, clipboard, heart.
 * In December she wears a Santa hat unless `hat={false}`.
 */
export default function Tala({ pose = 'wave', size = 120, hat, className = '', title }) {
  const santa = hat ?? new Date().getMonth() === 11;
  return (
    <svg className={`tala tala-${pose} ${className}`} viewBox="0 0 120 140" width={size} height={size * 140 / 120}
      role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} style={{ overflow: 'visible' }}>
      <path d="M84 122q30-2 26-30q-2-12-12-8" stroke="#E59A52" strokeWidth="9" fill="none" strokeLinecap="round" className="tala-tail" />
      <ellipse cx="60" cy="104" rx="32" ry="30" fill="#E59A52" />
      <ellipse cx="60" cy="110" rx="18" ry="20" fill="#F8D9B8" />
      <path d="M30 40 34 8l22 20zM64 28 86 8l4 32z" fill="#E59A52" />
      <path d="M36 32 38 16l11 10zM72 26l11-10 2 16z" fill="#F6C9A8" />
      <circle cx="60" cy="52" r="34" fill="#E59A52" />
      <path d="M50 22q3 6 0 11M60 20v11M70 22q-3 6 0 11" stroke="#C97A3A" strokeWidth="3.2" fill="none" strokeLinecap="round" />
      <g className="tala-eyes">
        <ellipse cx="47" cy="50" rx="5" ry="6.5" fill="#2B211C" />
        <ellipse cx="73" cy="50" rx="5" ry="6.5" fill="#2B211C" />
      </g>
      <circle cx="49" cy="47.5" r="1.8" fill="#fff" /><circle cx="75" cy="47.5" r="1.8" fill="#fff" />
      <path d="M56.5 60h7l-3.5 3.6z" fill="#D9707A" />
      <path d="M60 63.6q-3 4.5-7 2M60 63.6q3 4.5 7 2" stroke="#8a4b26" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <ellipse cx="38" cy="62" rx="6" ry="3.6" fill="#F08A7E" opacity=".55" />
      <ellipse cx="82" cy="62" rx="6" ry="3.6" fill="#F08A7E" opacity=".55" />
      <path d="M36 60H18M36 64l-17 4M84 60h18M84 64l17 4" stroke="#fff" strokeWidth="1.4" opacity=".8" />
      <ellipse cx="44" cy="132" rx="11" ry="7" fill="#F0B27A" />
      <ellipse cx="76" cy="132" rx="11" ry="7" fill="#F0B27A" />
      {pose === 'wave' && (
        <g className="tala-wave">
          <ellipse cx="98" cy="74" rx="8" ry="16" fill="#E59A52" transform="rotate(-20 98 74)" />
          <ellipse cx="103" cy="60" rx="8" ry="7" fill="#F0B27A" />
        </g>
      )}
      {pose === 'clipboard' && (
        <g>
          <rect x="34" y="86" width="52" height="40" rx="5" fill="#fff" stroke="#0f3d4c" strokeWidth="3" />
          <rect x="50" y="82" width="20" height="8" rx="3" fill="#0f3d4c" />
          <path d="M42 100l5 5 9-10M42 114h34" stroke="#1f7a45" strokeWidth="3.5" fill="none" strokeLinecap="round" />
          <ellipse cx="34" cy="104" rx="8" ry="7" fill="#F0B27A" /><ellipse cx="86" cy="104" rx="8" ry="7" fill="#F0B27A" />
        </g>
      )}
      {pose === 'heart' && (
        <g>
          <path d="M60 128c-16-10-22-18-22-26 0-6 5-10 10-10 5 0 9 3 12 7 3-4 7-7 12-7 5 0 10 4 10 10 0 8-6 16-22 26z" fill="#e5484d" />
          <ellipse cx="40" cy="108" rx="8" ry="7" fill="#F0B27A" /><ellipse cx="80" cy="108" rx="8" ry="7" fill="#F0B27A" />
        </g>
      )}
      {santa && (
        <g>
          <path d="M26 30q30-40 66-6l-6 10q-24-18-56 4z" fill="#d63b3b" />
          <path d="M90 26q16-14 22 8" stroke="#d63b3b" strokeWidth="10" fill="none" strokeLinecap="round" />
          <circle cx="114" cy="38" r="8" fill="#fff" />
          <rect x="22" y="26" width="74" height="12" rx="6" fill="#fff" transform="rotate(-6 59 32)" />
        </g>
      )}
    </svg>
  );
}
