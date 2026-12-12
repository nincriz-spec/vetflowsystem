// Illustrated scenes of pets being cared for, used on the staff login slideshow.
// Each scene fills its box (viewBox 1200 x 900, cropped from the centre).

function Defs({ id }) {
  return (
    <defs>
      <linearGradient id={`${id}-fur`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#E7B46F" /><stop offset="1" stopColor="#C98C45" /></linearGradient>
      <linearGradient id={`${id}-cat`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#E59A52" /><stop offset="1" stopColor="#C46D2C" /></linearGradient>
      <radialGradient id={`${id}-glow`} cx="0.5" cy="0.4" r="0.6"><stop offset="0" stopColor="#ffffff" stopOpacity="0.55" /><stop offset="1" stopColor="#ffffff" stopOpacity="0" /></radialGradient>
    </defs>
  );
}

/** Golden retriever, sitting. Drawn around (560..790, 160..580). */
function Dog({ id, x = 0, y = 0, s = 1, wet = false }) {
  const fur = wet ? '#D9A25E' : `url(#${id}-fur)`;
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx="676" cy="574" rx="150" ry="16" fill="#000" opacity="0.12" />
      <path className="ps-wag" d="M590 520c-46-6-64-58-40-92" stroke="#C98C45" strokeWidth="26" fill="none" strokeLinecap="round" />
      <path d="M580 530c0-82 44-142 108-142s100 54 100 128c0 40-14 58-34 58H612c-20 0-32-14-32-44z" fill={fur} />
      <path d="M700 396c40 10 66 58 64 116l-30 6c4-50-10-96-34-122z" fill="#F0C98B" opacity="0.8" />
      <rect x="672" y="470" width="36" height="104" rx="18" fill="#E2A960" />
      <rect x="718" y="470" width="36" height="104" rx="18" fill="#D49B54" />
      <ellipse cx="690" cy="572" rx="24" ry="9" fill="#F0C98B" />
      <ellipse cx="738" cy="572" rx="24" ry="9" fill="#F0C98B" />
      <path d="M654 250C638 318 634 380 640 434H774C780 372 772 310 754 250Z" fill={fur} />
      <path d="M700 300c30 6 52 50 52 120l-26 8c0-52-8-96-26-128z" fill="#F0C98B" opacity="0.7" />
      <path d="M648 300q48 26 106 0" stroke="#0c4f5e" strokeWidth="14" fill="none" strokeLinecap="round" />
      <circle cx="702" cy="320" r="10" fill="#E8C35A" />
      <ellipse cx="706" cy="232" rx="74" ry="70" fill={fur} />
      <path d="M640 196c-30 6-42 66-22 112 22 10 40-8 42-40z" fill="#B87A36" />
      <path d="M774 200c24 10 30 60 16 98-18 6-30-10-30-34z" fill="#B87A36" />
      <ellipse cx="712" cy="270" rx="44" ry="32" fill="#F3D2A0" />
      <ellipse cx="712" cy="252" rx="16" ry="11" fill="#2B211C" />
      <ellipse cx="707" cy="248" rx="5" ry="3" fill="#6A5A50" />
      <path d="M690 278q22 18 44 0" stroke="#2B211C" strokeWidth="3.5" fill="none" strokeLinecap="round" />
      <path d="M700 284q12 22 26 0z" fill="#E0756C" />
      <circle cx="682" cy="214" r="8" fill="#2B211C" /><circle cx="685" cy="211" r="2.6" fill="#fff" />
      <circle cx="740" cy="214" r="8" fill="#2B211C" /><circle cx="743" cy="211" r="2.6" fill="#fff" />
      <path d="M668 196q14-8 26 0M728 196q14-8 26 0" stroke="#A86F33" strokeWidth="3" fill="none" strokeLinecap="round" />
    </g>
  );
}

/** Ginger tabby, sitting. Drawn around (790..940, 380..580). */
function Cat({ id, x = 0, y = 0, s = 1 }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <ellipse cx="858" cy="578" rx="80" ry="12" fill="#000" opacity="0.12" />
      <path className="ps-wag" d="M906 566c40-4 50-44 26-66" stroke="#D07B36" strokeWidth="16" fill="none" strokeLinecap="round" />
      <ellipse cx="856" cy="520" rx="62" ry="56" fill={`url(#${id}-cat)`} />
      <path d="M884 476c10 10 14 22 14 34M896 492c6 8 8 18 8 28M870 470c8 12 10 24 10 36" stroke="#A9561F" strokeWidth="5" fill="none" strokeLinecap="round" />
      <ellipse cx="840" cy="540" rx="34" ry="38" fill="#F6E2C8" />
      <rect x="822" y="540" width="24" height="36" rx="12" fill="#F2DCC0" />
      <rect x="852" y="540" width="24" height="36" rx="12" fill="#E8C9A6" />
      <path d="M800 420l-6-40 32 20zM890 420l8-40-32 20z" fill="#D07B36" />
      <path d="M804 412l-2-20 15 10zM886 412l3-20-15 10z" fill="#F1B79A" />
      <ellipse cx="845" cy="440" rx="50" ry="44" fill={`url(#${id}-cat)`} />
      <path d="M833 402l3 14M845 400v15M857 402l-3 14M802 440h12M876 440h12" stroke="#A9561F" strokeWidth="4" strokeLinecap="round" />
      <ellipse cx="845" cy="458" rx="30" ry="20" fill="#F6E2C8" />
      <ellipse cx="826" cy="436" rx="7" ry="8" fill="#9DB45A" /><ellipse cx="826" cy="437" rx="2.4" ry="6" fill="#2B211C" />
      <ellipse cx="864" cy="436" rx="7" ry="8" fill="#9DB45A" /><ellipse cx="864" cy="437" rx="2.4" ry="6" fill="#2B211C" />
      <path d="M840 452l5 5 5-5z" fill="#D98C8C" />
      <path d="M818 458h-26M818 464h-24M872 458h26M872 464h24" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />
    </g>
  );
}

function Room({ id, wall, wall2, floor }) {
  return (
    <>
      <rect width="1200" height="900" fill={wall} />
      <rect width="1200" height="380" y="0" fill={wall2} opacity="0.5" />
      <circle cx="600" cy="300" r="520" fill={`url(#${id}-glow)`} />
      <rect y="660" width="1200" height="240" fill={floor} />
    </>
  );
}

/** A vet listening to a dog's heart on the exam table. */
function Checkup() {
  const id = 'ps1';
  return (
    <svg className="pet-scene" viewBox="0 0 1200 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <Defs id={id} />
      <Room id={id} wall="#cfe3e3" wall2="#e6f1f0" floor="#9fc3c0" />
      {/* cabinet and chart on the wall */}
      <rect x="120" y="170" width="200" height="250" rx="18" fill="#f5faf9" />
      <path d="M150 220h140M150 260h110M150 300h130M150 340h90" stroke="#9fc3c0" strokeWidth="10" strokeLinecap="round" />
      <rect x="880" y="150" width="210" height="110" rx="16" fill="#f5faf9" />
      <path d="M910 222l30-30 26 26 30-44 36 48" stroke="#0c4f5e" strokeWidth="8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      {/* exam table */}
      <rect x="300" y="600" width="600" height="46" rx="20" fill="#f5faf9" />
      <rect x="560" y="646" width="80" height="170" rx="14" fill="#7aa9a6" />
      <rect x="470" y="800" width="260" height="30" rx="15" fill="#6a9996" />
      <Dog id={id} x={-90} y={30} />
      {/* vet's arm with stethoscope */}
      <path d="M1220 300c-150 40-260 110-330 210" stroke="#0c4f5e" strokeWidth="96" strokeLinecap="round" fill="none" />
      <path d="M905 470c-20 30-40 46-70 52" stroke="#f1c9a5" strokeWidth="48" strokeLinecap="round" fill="none" />
      <path d="M846 516c-50 10-100-10-130-60" stroke="#2b3a40" strokeWidth="9" fill="none" strokeLinecap="round" />
      <path d="M1000 330c-40-60-120-80-190-50" stroke="#2b3a40" strokeWidth="9" fill="none" strokeLinecap="round" />
      <circle cx="700" cy="440" r="24" fill="#c7d2d6" stroke="#2b3a40" strokeWidth="8" />
      {/* heartbeat */}
      <path className="ps-pulse" d="M180 560h70l20-40 26 80 22-60 14 20h70" stroke="#e5533d" strokeWidth="8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A cat with its vaccination card fully stamped. */
function Vaccines() {
  const id = 'ps2';
  return (
    <svg className="pet-scene" viewBox="0 0 1200 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <Defs id={id} />
      <Room id={id} wall="#f3e3d3" wall2="#fbf1e6" floor="#e2c7a8" />
      <rect x="140" y="140" width="250" height="300" rx="125" fill="#fbf4ec" />
      <path d="M265 160v280M150 290h230" stroke="#f3e3d3" strokeWidth="10" />
      {/* vaccine card */}
      <g transform="rotate(-5 760 420)">
        <rect x="620" y="210" width="400" height="430" rx="26" fill="#ffffff" />
        <rect x="620" y="210" width="400" height="80" rx="26" fill="#0c4f5e" />
        <rect x="620" y="260" width="400" height="30" fill="#0c4f5e" />
        <circle cx="668" cy="250" r="20" fill="#e8c35a" />
        <path d="M700 250h180" stroke="#ffffff" strokeWidth="12" strokeLinecap="round" opacity="0.85" />
        {[0, 1, 2, 3].map((i) => (
          <g key={i} transform={`translate(0 ${i * 78})`}>
            <rect x="656" y="322" width="44" height="44" rx="12" fill={i < 3 ? '#dff1e6' : '#f4efe8'} />
            {i < 3 && <path d="M667 344l10 10 18-20" stroke="#1f7a4d" strokeWidth="7" fill="none" strokeLinecap="round" strokeLinejoin="round" />}
            <path d={`M724 336h${i === 1 ? 190 : 230}`} stroke="#3a4a4f" strokeWidth="10" strokeLinecap="round" opacity="0.75" />
            <path d="M724 358h120" stroke="#b9c4c7" strokeWidth="8" strokeLinecap="round" />
          </g>
        ))}
        <g transform="translate(930 560) rotate(14)" opacity="0.85">
          <circle r="46" fill="none" stroke="#e5533d" strokeWidth="6" />
          <ellipse cx="0" cy="10" rx="16" ry="13" fill="#e5533d" />
          <circle cx="-16" cy="-10" r="7" fill="#e5533d" /><circle cx="-4" cy="-18" r="7" fill="#e5533d" />
          <circle cx="10" cy="-17" r="7" fill="#e5533d" /><circle cx="20" cy="-6" r="7" fill="#e5533d" />
        </g>
      </g>
      {/* table and cat */}
      <rect x="150" y="640" width="560" height="40" rx="18" fill="#fbf4ec" />
      <Cat id={id} x={-430} y={-10} s={1.12} />
    </svg>
  );
}

/** Bath time: the dog in a tub of bubbles. */
function Grooming() {
  const id = 'ps3';
  const bubbles = [[350, 560, 34], [420, 520, 22], [880, 540, 30], [930, 600, 20], [820, 500, 16], [300, 460, 18], [960, 420, 26], [250, 380, 14], [1010, 340, 12], [470, 430, 12]];
  return (
    <svg className="pet-scene" viewBox="0 0 1200 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <Defs id={id} />
      <Room id={id} wall="#dfe7f4" wall2="#eef3fa" floor="#b9c7de" />
      {/* tiles */}
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <path key={i} d={`M${i * 160} 0v660`} stroke="#ffffff" strokeWidth="4" opacity="0.6" />)}
      {[0, 1, 2, 3].map((i) => <path key={i} d={`M0 ${i * 160 + 100}h1200`} stroke="#ffffff" strokeWidth="4" opacity="0.6" />)}
      {/* shower */}
      <path d="M980 120v120h-90" stroke="#8d9bb3" strokeWidth="16" fill="none" strokeLinecap="round" />
      <path d="M850 240h80l-12 40h-56z" fill="#8d9bb3" />
      {[0, 1, 2, 3, 4].map((i) => <path key={i} className="ps-drop" style={{ animationDelay: `${i * 0.25}s` }} d={`M${866 + i * 12} 300l-${10 + i * 4} 60`} stroke="#9ec3ef" strokeWidth="6" strokeLinecap="round" />)}
      <Dog id={id} x={-90} y={20} wet />
      {/* tub */}
      <path d="M250 560h700l-40 210c-6 30-30 50-60 50H350c-30 0-54-20-60-50z" fill="#ffffff" />
      <rect x="230" y="540" width="740" height="44" rx="22" fill="#f3f6fb" />
      <rect x="330" y="820" width="40" height="40" rx="10" fill="#8d9bb3" />
      <rect x="830" y="820" width="40" height="40" rx="10" fill="#8d9bb3" />
      {/* foam over the tub rim */}
      <path d="M260 560c20-60 80-60 100-20 20-50 90-50 110-10 30-40 90-30 100 10 30-40 100-40 110 0 30-30 90-20 100 20 30-30 80-20 90 20z" fill="#ffffff" />
      {bubbles.map(([x, y, r], i) => (
        <circle key={i} className="ps-bubble" style={{ animationDelay: `${(i % 5) * 0.6}s` }} cx={x} cy={y} r={r} fill="#ffffff" stroke="#c6d6ee" strokeWidth="4" opacity="0.9" />
      ))}
    </svg>
  );
}

/** Dog and cat side by side, going home healthy. */
function Home() {
  const id = 'ps4';
  return (
    <svg className="pet-scene" viewBox="0 0 1200 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <Defs id={id} />
      <Room id={id} wall="#e5eedf" wall2="#f3f7ef" floor="#c3d4b5" />
      {/* door with leaf */}
      <rect x="840" y="150" width="230" height="510" rx="24" fill="#f7faf4" />
      <rect x="870" y="185" width="170" height="200" rx="14" fill="#d5e4c9" />
      <circle cx="1040" cy="470" r="12" fill="#8ea57c" />
      <path d="M180 660c-10-120 30-210 90-260M180 660c30-90 90-130 150-140M180 660c-40-70-100-90-150-80" stroke="#8ea57c" strokeWidth="14" fill="none" strokeLinecap="round" />
      <rect x="140" y="640" width="90" height="70" rx="16" fill="#d9a98a" />
      {/* rug */}
      <ellipse cx="560" cy="640" rx="360" ry="56" fill="#f3e3d3" />
      <Dog id={id} x={-160} y={50} />
      <Cat id={id} x={-200} y={66} />
      {/* hearts */}
      <g transform="translate(0 -90)"><path className="ps-heart" d="M600 210c-30-40-90-10-60 40l60 54 60-54c30-50-30-80-60-40z" fill="#e5533d" />
      <path className="ps-heart ps-heart-2" d="M720 300c-14-18-42-4-28 18l28 24 28-24c14-22-14-36-28-18z" fill="#f08a76" /></g>
    </svg>
  );
}

export const SCENES = { checkup: Checkup, vaccines: Vaccines, grooming: Grooming, home: Home };
