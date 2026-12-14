import { AVATARS } from '../utils/avatars.js';
import { initials } from '../utils/format.js';

/** A staff member's picture: their chosen animal, or their initials. */
export default function StaffAvatar({ avatar, name, size = 32, className = '' }) {
  const a = AVATARS[avatar];
  if (!a) return <span className={`avatar ${className}`} style={{ width: size, height: size, fontSize: size * 0.38 }}>{initials(name)}</span>;
  return (
    <span className={`avatar avatar-pet ${className}`} title={name}
      style={{ width: size, height: size, fontSize: size * 0.6, background: a[1] }} aria-label={name}>{a[0]}</span>
  );
}
