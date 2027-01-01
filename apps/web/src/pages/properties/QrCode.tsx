import { create } from 'qrcode';

/** The white border a scanner needs, in modules. */
const QUIET_ZONE = 4;

/**
 * `value` as a QR code: SVG, black on white, error correction M, quiet zone
 * included in `size`. Drawn here, so nothing leaves the browser.
 */
export function QrCode({ value, size, label }: { value: string; size: string; label: string }) {
  const { modules } = create(value, { errorCorrectionLevel: 'M' });
  let path = '';
  for (let row = 0; row < modules.size; row += 1) {
    for (let column = 0; column < modules.size; column += 1) {
      if (modules.get(row, column)) path += `M${column + QUIET_ZONE} ${row + QUIET_ZONE}h1v1h-1z`;
    }
  }
  const side = modules.size + QUIET_ZONE * 2;
  return (
    <svg
      role="img"
      aria-label={label}
      data-value={value}
      viewBox={`0 0 ${side} ${side}`}
      shapeRendering="crispEdges"
      style={{ width: size, height: size, display: 'block', flexShrink: 0 }}
    >
      <rect width={side} height={side} fill="#ffffff" />
      <path d={path} fill="#000000" />
    </svg>
  );
}
