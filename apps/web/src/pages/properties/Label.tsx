import type { CSSProperties } from 'react';

import type { Place, Property } from './api';
import { labelContext, labelLink, type LabelSize } from './labels';
import { QrCode } from './QrCode';

/** At most two lines, then cut. */
const twoLines: CSSProperties = {
  display: '-webkit-box',
  WebkitBoxOrient: 'vertical',
  WebkitLineClamp: 2,
  overflow: 'hidden',
  overflowWrap: 'anywhere',
  lineHeight: 1.2,
};

/** One label at its real size, the same on screen and on paper. */
export function Label({ property, place, size }: { property: Property; place: Place; size: LabelSize }) {
  return (
    <div
      className="label"
      style={{
        width: `${size.width}mm`,
        height: `${size.height}mm`,
        display: 'flex',
        alignItems: 'center',
        overflow: 'hidden',
        boxSizing: 'border-box',
        background: '#ffffff',
        color: '#000000',
      }}
    >
      <QrCode value={labelLink(place.labelCode)} size={`${size.code}mm`} label={`QR code for ${place.name}`} />
      <div style={{ flex: 1, minWidth: 0, paddingRight: '1.5mm' }}>
        <div style={{ ...twoLines, fontSize: '10pt', fontWeight: 700 }}>{place.name}</div>
        <div style={{ ...twoLines, fontSize: '7pt', marginTop: '1mm' }}>{labelContext(property, place)}</div>
      </div>
    </div>
  );
}
