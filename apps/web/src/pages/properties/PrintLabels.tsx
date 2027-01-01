import { GlobalStyles } from '@mui/material';
import { createPortal } from 'react-dom';

import type { Place, Property } from './api';
import { Label } from './Label';
import { PER_SHEET, type LabelSize } from './labels';

/**
 * What the printer gets: only the labels, at their size, on pages of their size.
 * It sits directly in `<body>` so that everything else (shell, banners, dialogs)
 * can be hidden with one rule. Invisible on screen.
 */
export function PrintLabels({ property, places, size }: { property: Property; places: Place[]; size: LabelSize }) {
  const { page, sheet } = size;
  const sheets: Place[][] = [];
  if (sheet) for (let start = 0; start < places.length; start += PER_SHEET) sheets.push(places.slice(start, start + PER_SHEET));

  return (
    <>
      <GlobalStyles
        styles={`
          @page { size: ${page.width}mm ${page.height}mm; margin: 0; }
          .label-print-root { display: none; }
          @media print {
            html, body { margin: 0 !important; padding: 0 !important; background: #ffffff !important; color-scheme: light !important; }
            body > *:not(.label-print-root) { display: none !important; }
            .label-print-root { display: block; }
            .label-print-root > * { break-inside: avoid; }
            .label-print-root > *:not(:last-child) { break-after: page; }
          }
        `}
      />
      {createPortal(
        <div className="label-print-root">
          {sheet
            ? sheets.map((labels, index) => (
                <div
                  className="label-sheet"
                  key={index}
                  style={{
                    width: `${page.width}mm`,
                    // A hair short of the page, so rounding never adds a blank one.
                    height: `${page.height - 0.5}mm`,
                    boxSizing: 'border-box',
                    overflow: 'hidden',
                    paddingTop: `${sheet.top}mm`,
                    paddingLeft: `${sheet.left}mm`,
                    display: 'grid',
                    gridTemplateColumns: `repeat(3, ${size.width}mm)`,
                    gridAutoRows: `${size.height}mm`,
                    columnGap: `${sheet.columnGap}mm`,
                    alignContent: 'start',
                  }}
                >
                  {labels.map((place) => (
                    <Label key={place.id} property={property} place={place} size={size} />
                  ))}
                </div>
              ))
            : places.map((place) => <Label key={place.id} property={property} place={place} size={size} />)}
        </div>,
        document.body,
      )}
    </>
  );
}
