// The document itself, with what was read marked on it: a numbered box per line
// and a highlight per value of the purchase. A PDF is drawn page by page.
import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import { usePlatformHost } from '@marinoscar/platform-web/core';

import type { Rect } from '../../../pictures/framing';
import { getEvidence } from '../../../pictures/api';
import { fileUrl } from '../../inventory/evidenceApi';
import type { PdfDocument } from '../../inventory/pdf';
import type { Capture } from '../api';
import { PhotoWithBoxes } from '../PhotoWithBoxes';

const percent = (n: number) => `${n * 100}%`;

function Marks({ boxes }: { boxes: Array<{ key: string; box: Rect; label?: number }> }) {
  return (
    <>
      {boxes.map(({ key, box, label }) => (
        <Box
          key={key}
          aria-hidden
          sx={{ position: 'absolute', left: percent(box.x), top: percent(box.y), width: percent(box.w), height: percent(box.h), bgcolor: 'rgba(255,208,46,0.3)', borderRadius: 1, pointerEvents: 'none' }}
        >
          {label !== undefined && (
            <Box component="span" sx={{ position: 'absolute', left: -12, top: -4, width: 22, height: 22, borderRadius: '50%', display: 'grid', placeItems: 'center', bgcolor: '#ffd02e', color: '#211a00', fontSize: 12, fontWeight: 800 }}>
              {label}
            </Box>
          )}
        </Box>
      ))}
    </>
  );
}

function PdfPage({ evidenceId, page, boxes }: { evidenceId: string; page: number; boxes: Array<{ key: string; box: Rect; label?: number }> }) {
  const { api } = usePlatformHost();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let document: PdfDocument | null = null;
    let stopped = false;
    void (async () => {
      try {
        const { openPdf } = await import('../../inventory/pdf');
        document = await openPdf((await fileUrl(api, evidenceId)).url);
        if (!stopped && canvas.current) await document.render(page, canvas.current, canvas.current.parentElement!.clientWidth);
      } catch {
        if (!stopped) setFailed(true);
      }
    })();
    return () => {
      stopped = true;
      document?.close();
    };
  }, [api, evidenceId, page]);
  if (failed) return <Alert severity="info">This page cannot be shown here. The file is kept.</Alert>;
  return (
    <Box sx={{ position: 'relative', bgcolor: '#fff', borderRadius: 3, overflow: 'hidden' }}>
      <canvas ref={canvas} aria-label={`Page ${page} of the document`} role="img" style={{ display: 'block', width: '100%' }} />
      <Marks boxes={boxes} />
    </Box>
  );
}

export function DocumentPanel({ capture }: { capture: Capture }) {
  const { api } = usePlatformHost();
  const [at, setAt] = useState({ file: 0, page: 1 });
  const [pdf, setPdf] = useState<boolean | null>(null);
  const photo = capture.photos[at.file];
  useEffect(() => {
    if (!photo) return;
    let stopped = false;
    setPdf(null);
    void getEvidence(api, photo.evidenceId).then(
      (file) => !stopped && setPdf((file as { mimeType?: string }).mimeType === 'application/pdf'),
      () => !stopped && setPdf(false),
    );
    return () => {
      stopped = true;
    };
  }, [api, photo?.evidenceId]);
  if (!photo) return null;

  const lines = capture.proposals.filter((each) => each.line?.photoId === photo.id && each.line.page === at.page);
  const boxes = [
    ...lines.flatMap((each) => (each.line!.box ? [{ key: each.id, box: each.line!.box, label: each.position }] : [])),
    ...(capture.invoice?.sources ?? []).flatMap((each) => (each.box && each.photoId === photo.id && each.page === at.page ? [{ key: each.field, box: each.box }] : [])),
  ];
  const pages = Math.max(at.page, ...capture.proposals.filter((each) => each.line?.photoId === photo.id).map((each) => each.line!.page));
  return (
    <Stack spacing={1.5}>
      {pdf === null ? null : pdf ? (
        <PdfPage evidenceId={photo.evidenceId} page={at.page} boxes={boxes} />
      ) : (
        <Box sx={{ position: 'relative' }}>
          <PhotoWithBoxes photo={photo} proposals={lines.map((each) => ({ ...each, box: each.line!.box }))} selectedId={null} onSelect={() => undefined} alt="The document" />
        </Box>
      )}
      <Typography variant="body2" color="text.secondary">
        {pdf ? `PDF, page ${at.page}. ` : 'Picture of a receipt or order. '}Marked: what was read.
      </Typography>
      {(pages > 1 || capture.photos.length > 1) && (
        <Stack direction="row" useFlexGap sx={{ gap: 1, flexWrap: 'wrap' }}>
          {capture.photos.flatMap((each, file) =>
            Array.from({ length: file === at.file ? pages : 1 }, (_, index) => (
              <Button
                key={`${each.id}-${index}`}
                variant={file === at.file && index + 1 === at.page ? 'contained' : 'outlined'}
                onClick={() => setAt({ file, page: index + 1 })}
                sx={{ minHeight: 44 }}
              >
                {capture.photos.length > 1 ? `File ${file + 1}, page ${index + 1}` : `Page ${index + 1}`}
              </Button>
            )),
          )}
        </Stack>
      )}
    </Stack>
  );
}
