import { useRef, useState, type ReactNode } from 'react';
import { Box, Button, IconButton, Typography, type SxProps, type Theme } from '@mui/material';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import { usePlatformHost } from '@marinoscar/platform-web/core';

import { getEvidence, type PictureData } from './api';
import { categoryIcon } from './categoryIcon';
import { frameImage, type Rect } from './framing';

// The only place a stored picture or document preview becomes an <img>
// (__tests__/noStoredImg.test.ts holds the rest of the app to it).

/** `list`: 1:1. `card`: 4:3. `whole`: the whole picture on dark, filling its parent. */
export type PictureUse = 'list' | 'card' | 'whole';

export interface PictureProps {
  picture: PictureData | null | undefined;
  /** The title, or the kind and date (or the item's name in a list). */
  alt: string;
  use: PictureUse;
  /** A page of a document: its top when small, all of it when large. */
  document?: boolean;
  categoryId?: string | null;
  /** Instead of the category's icon when there is nothing to draw. */
  icon?: ReactNode;
  /** Words under that icon. */
  caption?: string;
  /** Frames as if this were the saved focus ("Adjust frame" previews). */
  focus?: Rect | null;
  /** `sizes` of the `srcset`. */
  sizes?: string;
  /** No "Try again" button where the picture is only a small handle on something else. */
  retry?: boolean;
  sx?: SxProps<Theme>;
  /** The drawn image's own size, once it loaded: to mark a part of it. */
  onSize?: (size: { width: number; height: number }) => void;
}

const SHAPES: Record<PictureUse, { sizes: string; sx: object }> = {
  list: { sizes: '64px', sx: { width: 64, aspectRatio: '1 / 1', borderRadius: '12px', flexShrink: 0 } },
  // A card's `sizes` depends on the picture: see `cardSizes`.
  card: { sizes: '400px', sx: { width: '100%', aspectRatio: '4 / 3' } },
  whole: { sizes: '(max-width: 900px) 100vw, 900px', sx: { width: '100%', height: '100%' } },
};
const FRAMES = { list: { width: 1, height: 1 }, card: { width: 4, height: 3 } };
const WIDTHS = ['320', '960', '1920'] as const;

/**
 * A card's picture on a phone: how wide to say it is, so that a 3x screen takes
 * the 960 version and not the 1920. A card is about 360 px wide; twice that is
 * sharp (240 x 3), and where the 960 still gives one and a half times, it is
 * enough. `shown` is the picture's width as a share of the frame's: a wide
 * picture is cropped, so it is wider than the card.
 */
function phoneCardWidth(size: { width: number; height: number } | null, shown: number): number {
  // The long side is 960, so a tall picture is narrower than that.
  const medium = 960 * (size ? Math.min(1, size.width / size.height) : 1);
  const sharp = 240 * shown;
  return Math.floor(medium >= 539 * shown ? Math.min(sharp, medium / 3) : sharp);
}

const percent = (n: number) => `${Math.round(n * 1e4) / 100}%`;

/**
 * Another picture, or other sizes of it, starts over. New signed links to the
 * same sizes do not: every answer has new ones, and what is drawn stays drawn.
 */
export function Picture(props: PictureProps) {
  const { picture } = props;
  return <Drawn key={picture ? [picture.evidenceId, ...WIDTHS.filter((w) => picture.urls[w])].join('|') : 'none'} {...props} />;
}

function Drawn({ picture: given, alt, use, document = false, categoryId, icon, caption, focus, sizes, retry = true, sx, onSize }: PictureProps) {
  const { api } = usePlatformHost();
  /** The links in use: the first ones, until one fails. The rest is as given now. */
  const [urls, setUrls] = useState(given?.urls);
  const picture = given && urls ? { ...given, urls } : given;
  const [state, setState] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [attempt, setAttempt] = useState(0);
  const renewed = useRef(false);

  const available = WIDTHS.flatMap((width) => (picture?.urls[width] ? [{ width, url: picture.urls[width] }] : []));
  const white = picture?.backdrop === 'white';

  /** Signed links expire: ask for the record again and draw it with new ones. */
  const renew = async () => {
    setState('loading');
    try {
      const fresh = await getEvidence(api, picture!.evidenceId);
      setUrls(fresh.picture?.urls);
      setAttempt((n) => n + 1);
    } catch {
      setState('failed');
    }
  };
  // Once without the person noticing; after that it says so.
  const failed = () => {
    if (renewed.current) return setState('failed');
    renewed.current = true;
    void renew();
  };

  const shape = SHAPES[use];
  const whole = use === 'whole';
  const size = picture?.width && picture.height ? { width: picture.width, height: picture.height } : null;

  const style = () => {
    const fill = { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%' } as const;
    if (whole || white) return { ...fill, objectFit: 'contain' } as const;
    const at = focus === undefined ? (picture?.focus ?? null) : focus;
    if (!size) {
      const position = at ? `${percent(at.x + at.w / 2)} ${percent(at.y + at.h / 2)}` : document ? 'top' : 'center';
      return { ...fill, objectFit: 'cover', objectPosition: position } as const;
    }
    const framing = frameImage(size, at, FRAMES[use as 'list' | 'card'], document ? 'top' : 'center');
    return {
      position: 'absolute',
      left: percent(framing.left),
      top: percent(framing.top),
      width: percent(framing.width),
      height: percent(framing.height),
      maxWidth: 'none',
    } as const;
  };

  /** The `w` of a `srcset` entry: a size is the long side, so for a card the real width is said. */
  const widthOf = (nominal: string) =>
    use === 'card' && size ? Math.round(Number(nominal) * Math.min(1, size.width / size.height)) : Number(nominal);
  const cardSizes = () => {
    const at = focus === undefined ? (picture?.focus ?? null) : focus;
    const shown = !size ? 1 : white ? Math.min(1, (size.width * 3) / (size.height * 4)) : frameImage(size, at, FRAMES.card, document ? 'top' : 'center').width;
    return `(max-width: 600px) ${phoneCardWidth(size, shown)}px, 400px`;
  };

  const none = available.length === 0;
  const Icon = categoryIcon(categoryId);
  const background = () => {
    if (state === 'failed' || none) return 'action.hover';
    if (white) return '#fff';
    if (whole) return '#0b0b0b';
    return picture?.color ?? 'action.hover';
  };

  return (
    <Box
      data-picture-state={none ? 'none' : state}
      {...(none && { role: 'img', 'aria-label': alt })}
      sx={[
        (theme) => ({
          position: 'relative',
          overflow: 'hidden',
          display: 'grid',
          placeItems: 'center',
          bgcolor: background(),
          // A thin light edge keeps a dark photo apart from a dark page; colours are not touched.
          '&::after': {
            content: '""',
            position: 'absolute',
            inset: 0,
            borderRadius: 'inherit',
            pointerEvents: 'none',
            boxShadow: `inset 0 0 0 1px ${theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.12)'}`,
          },
        }),
        shape.sx,
        ...(Array.isArray(sx) ? sx : [sx]),
      ]}
    >
      {none ? (
        <Box sx={{ display: 'grid', justifyItems: 'center', gap: 0.5, color: 'text.secondary' }}>
          {icon ?? <Icon aria-hidden sx={{ fontSize: use === 'list' ? 24 : 48 }} />}
          {caption && <Typography variant="caption">{caption}</Typography>}
        </Box>
      ) : state === 'failed' ? (
        <Box role="group" aria-label={`${alt}: could not load`} sx={{ display: 'grid', justifyItems: 'center', gap: 0.5, position: 'relative', zIndex: 2 }}>
          {use === 'list' ? (
            retry ? (
              <IconButton aria-label="Could not load the picture. Try again" onClick={() => void renew()} sx={{ width: 44, height: 44, color: 'warning.main' }}>
                <PhotoCameraOutlinedIcon />
              </IconButton>
            ) : (
              <PhotoCameraOutlinedIcon role="img" aria-label="Could not load the picture" sx={{ color: 'warning.main' }} />
            )
          ) : (
            <>
              <PhotoCameraOutlinedIcon aria-hidden sx={{ fontSize: 40, color: 'warning.main' }} />
              <Typography variant="caption" color="text.secondary">
                Could not load
              </Typography>
              {retry && (
                <Button size="small" color="inherit" onClick={() => void renew()} sx={{ minHeight: 44 }}>
                  Try again
                </Button>
              )}
            </>
          )}
        </Box>
      ) : (
        <img
          key={attempt}
          alt={alt}
          src={(whole ? available.at(-1) : available[0])!.url}
          srcSet={available.map(({ width, url }) => `${url} ${widthOf(width)}w`).join(', ')}
          sizes={sizes ?? (use === 'card' ? cardSizes() : shape.sizes)}
          loading={whole ? 'eager' : 'lazy'}
          decoding="async"
          draggable={false}
          onLoad={(event) => {
            setState('loaded');
            const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
            if (width && height) onSize?.({ width, height });
          }}
          onError={failed}
          style={style()}
        />
      )}
    </Box>
  );
}
