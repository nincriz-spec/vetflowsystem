import { BRAND } from '../brand.js';

export default function Logo({ size = 32, title, by = false }) {
  return (
    <span className="logo">
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="8" fill="var(--teal)" />
        <path d="M13 7h6v6h6v6h-6v6h-6v-6H7v-6h6z" fill="#fff" />
      </svg>
      {title && <span className="logo-text">{title}</span>}
    </span>
  );
}
