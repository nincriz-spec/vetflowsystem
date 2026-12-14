import { useMemo } from 'react';
import { qrPath } from '../utils/qr.js';

/** A crisp QR code as SVG. */
export default function QrCode({ text, size = 160, className = '', title }) {
  const qr = useMemo(() => { try { return qrPath(text); } catch { return null; } }, [text]);
  if (!qr) return null;
  return (
    <svg className={`qr ${className}`} viewBox={`0 0 ${qr.view} ${qr.view}`} width={size} height={size} role="img" aria-label={title ?? `QR code for ${text}`} shapeRendering="crispEdges">
      <rect width={qr.view} height={qr.view} fill="#fff" />
      <path d={qr.d} fill="#111" />
    </svg>
  );
}
