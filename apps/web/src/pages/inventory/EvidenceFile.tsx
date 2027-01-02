// The file of the evidence page: a photo or a PDF page, with the region that
// proves the selected detail marked. Links expire: a failed one is asked for again.
import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, IconButton, Stack, Typography } from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { usePlatformHost } from '@marinoscar/platform-web/core';

import { altText, type Evidence } from '../../pictures/api';
import type { Rect } from '../../pictures/framing';
import { Picture } from '../../pictures/Picture';
import { fileUrl } from './evidenceApi';
import type { PdfDocument } from './pdf';

export interface Mark {
  region: Rect;
  label: string;
}

const percent = (n: number) => `${n * 100}%`;

function Region({ mark }: { mark: Mark }) {
  const { x, y, w, h } = mark.region;
  return (
    <Box
      role="img"
      aria-label={mark.label}
      data-testid="region"
      style={{ left: percent(x), top: percent(y), width: percent(w), height: percent(h) }}
      sx={{ position: 'absolute', zIndex: 2, border: '2px solid #ffd02e', bgcolor: 'rgba(255,208,46,0.25)', borderRadius: 0.5, pointerEvents: 'none' }}
    />
  );
}

function Photo({ file, mark }: { file: Evidence; mark: Mark | null }) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(
    file.picture?.width && file.picture.height ? { width: file.picture.width, height: file.picture.height } : null,
  );
  return (
    // The box has the image's own shape, so fractions of it are fractions of the image.
    <Box
      sx={{
        position: 'relative',
        width: '100%',
        mx: 'auto',
        aspectRatio: size ? `${size.width} / ${size.height}` : '4 / 3',
        maxWidth: size ? `calc(70vh * ${size.width / size.height})` : undefined,
      }}
    >
      <Picture picture={file.picture} alt={altText(file)} use="whole" onSize={setSize} />
      {mark && size && <Region mark={mark} />}
    </Box>
  );
}

function Pdf({ file, page, mark }: { file: Evidence; page: number; mark: Mark | null }) {
  const { api } = usePlatformHost();
  const [attempt, setAttempt] = useState(0);
  const [doc, setDoc] = useState<PdfDocument | null>(null);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(page);
  const [drawn, setDrawn] = useState<number | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => setShown(page), [page]);

  useEffect(() => {
    let gone = false;
    let opened: PdfDocument | null = null;
    setDoc(null);
    setFailed(false);
    const open = async () => {
      const { openPdf } = await import('./pdf');
      // Each try signs a new link: the one before may have expired.
      return openPdf((await fileUrl(api, file.id)).url);
    };
    open()
      .catch(open)
      .then((result) => {
        opened = result;
        if (gone) result.close();
        else setDoc(result);
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
      opened?.close();
    };
  }, [api, file.id, attempt]);

  const number = doc ? Math.min(shown, doc.pages) : shown;
  useEffect(() => {
    if (!doc || !canvas.current) return;
    let gone = false;
    setDrawn(null);
    doc
      .render(number, canvas.current, box.current?.clientWidth || 800)
      .then(() => !gone && setDrawn(number))
      // A page drawn over by the next one is cancelled, not broken.
      .catch((e: { name?: string }) => !gone && e?.name !== 'RenderingCancelledException' && setFailed(true));
    return () => {
      gone = true;
    };
  }, [doc, number]);

  if (failed) {
    return (
      <Alert
        severity="error"
        action={
          <Button color="inherit" onClick={() => setAttempt((n) => n + 1)} sx={{ minHeight: 44 }}>
            Try again
          </Button>
        }
      >
        This document could not be opened.
      </Alert>
    );
  }
  return (
    <Stack spacing={1} sx={{ alignItems: 'center' }}>
      {!doc && <CircularProgress aria-label="Loading" />}
      <Box ref={box} sx={{ width: '100%', maxWidth: 800 }}>
        <Box sx={{ position: 'relative', display: doc ? 'block' : 'none' }}>
          <Box
            component="canvas"
            ref={canvas}
            role="img"
            aria-label={`${altText(file)}, page ${number}`}
            sx={{ display: 'block', width: '100%', bgcolor: '#fff', borderRadius: 1 }}
          />
          {mark && drawn === page && <Region mark={mark} />}
        </Box>
      </Box>
      {doc && doc.pages > 1 && (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <IconButton aria-label="Previous page" disabled={number <= 1} onClick={() => setShown(number - 1)} sx={{ width: 44, height: 44 }}>
            <ChevronLeftIcon />
          </IconButton>
          <Typography>
            Page {number} of {doc.pages}
          </Typography>
          <IconButton aria-label="Next page" disabled={number >= doc.pages} onClick={() => setShown(number + 1)} sx={{ width: 44, height: 44 }}>
            <ChevronRightIcon />
          </IconButton>
        </Stack>
      )}
    </Stack>
  );
}

export function EvidenceFile({ file, page, mark }: { file: Evidence; page: number | null; mark: Mark | null }) {
  if (file.mimeType === 'application/pdf') return <Pdf key={file.id} file={file} page={page ?? 1} mark={mark} />;
  if (file.picture) return <Photo key={file.id} file={file} mark={mark} />;
  // An HEIC has nothing to show until its preview is made.
  if (file.previewState === 'pending') {
    return (
      <Typography role="status" color="text.secondary">
        The preview is being made. It appears here in a moment.
      </Typography>
    );
  }
  return <Typography color="text.secondary">This kind of file cannot be shown here. Download it to see it.</Typography>;
}
