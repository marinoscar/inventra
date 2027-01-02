import { useEffect, useId, useRef, useState } from 'react';
import {
  Box,
  Button,
  Dialog,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CloseIcon from '@mui/icons-material/Close';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';

import { MAX_PHOTOS } from '@app/shared';

import { countWaiting } from '../putaway/api';

export interface AddTarget {
  id: string;
  name: string;
}

/** The ways this person can add things now; none for someone who can only look. */
export function useAddWays() {
  const { viewer } = usePlatformHost();
  // Photos need AI to be looked at; by hand always works.
  const photos = viewer.isFeatureEnabled('ai') && viewer.hasPermission('capture:use');
  const byHand = viewer.hasPermission('inventory:write');
  return { photos, byHand, any: photos || byHand };
}

/** The shell draws its bottom bar below this width. */
export function useBottomBar() {
  const theme = useTheme();
  return useMediaQuery(theme.breakpoints.down('sm'));
}

/** Room under a page so its end can be scrolled clear of the fixed button, and messages sit above it. */
export const ADD_THINGS_ROOM = { pb: 11, '--inventra-message-bottom': 'calc(136px + env(safe-area-inset-bottom, 0px))' } as const;

function Way({ icon, title, text, autoFocus, ...link }: { icon: React.ReactNode; title: string; text?: string; autoFocus?: boolean } & ({ to: string; state?: unknown } | { onClick: () => void })) {
  const id = useId();
  const behaviour = 'to' in link ? { component: RouterLink, to: link.to, state: link.state, replace: true } : { onClick: link.onClick };
  return (
    <Box component="li" sx={{ borderTop: 1, borderColor: 'divider' }}>
      <ListItemButton {...behaviour} autoFocus={autoFocus} aria-labelledby={`${id}-title`} aria-describedby={text ? `${id}-text` : undefined} sx={{ gap: 2, px: 0, py: 1.5, minHeight: 64 }}>
        <Box
          aria-hidden
          sx={(theme) => ({
            width: 44,
            height: 44,
            flexShrink: 0,
            display: 'grid',
            placeItems: 'center',
            borderRadius: 2,
            color: 'primary.main',
            bgcolor: `color-mix(in srgb, ${theme.palette.primary.main} 18%, transparent)`,
          })}
        >
          {icon}
        </Box>
        <ListItemText
          primary={title}
          secondary={text}
          slotProps={{ primary: { id: `${id}-title`, sx: { fontWeight: 600 } }, secondary: { id: `${id}-text` } }}
          sx={{ minWidth: 0, overflowWrap: 'anywhere' }}
        />
        <ArrowForwardIcon aria-hidden fontSize="small" />
      </ListItemButton>
    </Box>
  );
}

export interface AddThingsProps {
  /** What the button adds to: one place, or a property's top places to choose from. */
  targets: AddTarget[];
  /** The panel's title before a place is chosen: the property's name. */
  name?: string;
}

/**
 * The one button that adds things to a place: fixed above the navigation on a
 * phone, in the flow (top right) on wider screens. It opens a sheet or a dialog
 * with the ways to add. Being open is a history entry, so Back closes it.
 */
export function AddThings({ targets, name }: AddThingsProps) {
  const ways = useAddWays();
  const phone = useBottomBar();
  const navigate = useNavigate();
  const location = useLocation();
  const titleId = useId();
  const [chosen, setChosen] = useState<AddTarget | null>(null);
  const state = location.state as Record<string, unknown> | null;
  const open = state?.addThings === true;
  /** Two quick closes must not go back two entries. */
  const closing = useRef(false);
  const { api } = usePlatformHost();
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    if (!open || !ways.byHand) return;
    let current = true;
    void countWaiting(api).then((total) => current && setWaiting(total));
    return () => {
      current = false;
    };
  }, [api, open, ways.byHand]);

  if (!ways.any || targets.length === 0) return null;

  const target = targets.length === 1 ? targets[0]! : chosen;

  const show = () => {
    closing.current = false;
    setChosen(null);
    navigate(location, { state: { ...state, addThings: true } });
  };
  const close = () => {
    if (closing.current) return;
    closing.current = true;
    navigate(-1);
  };

  const panel = (
    <Box sx={{ px: { xs: 2, sm: 3 }, pt: { xs: 1, sm: 2 }, pb: { xs: 'calc(16px + env(safe-area-inset-bottom, 0px))', sm: 2 } }}>
      {phone && <Box aria-hidden sx={{ width: 40, height: 4, borderRadius: 2, bgcolor: 'divider', mx: 'auto', mb: 1 }} />}
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between', pb: 1 }}>
        <Typography id={titleId} variant="h6" component="h2" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          Add to {target?.name ?? name}
        </Typography>
        <IconButton aria-label="Close" onClick={close} sx={{ width: 44, height: 44, mr: -1 }}>
          <CloseIcon />
        </IconButton>
      </Stack>
      {target ? (
        <List disablePadding aria-label="Ways to add">
          {ways.photos && (
            <Way
              icon={<PhotoCameraOutlinedIcon />}
              title="Photos"
              text={phone ? `One thing or many, up to ${MAX_PHOTOS} photos` : `Choose or drop up to ${MAX_PHOTOS} photos`}
              autoFocus={chosen !== null}
              to={`/capture?place=${target.id}`}
            />
          )}
          {ways.byHand && (
            <Way
              icon={<EditOutlinedIcon />}
              title="By hand"
              text="Type one item. Works without AI"
              autoFocus={chosen !== null && !ways.photos}
              to={`/inventory/new?place=${target.id}`}
              state={{ from: location.pathname }}
            />
          )}
          {ways.byHand && waiting > 0 && (
            <Way
              icon={<PlaceOutlinedIcon />}
              title="Put away here"
              text={waiting === 1 ? '1 thing has no place yet' : `${waiting} things have no place yet`}
              to={`/put-away?place=${target.id}`}
            />
          )}
        </List>
      ) : (
        <>
          <Typography color="text.secondary" sx={{ pb: 1 }}>
            Which place?
          </Typography>
          <List disablePadding aria-label="Which place">
            {targets.map((each) => (
              <Way key={each.id} icon={<PlaceOutlinedIcon />} title={each.name} onClick={() => setChosen(each)} />
            ))}
          </List>
        </>
      )}
    </Box>
  );

  return (
    <>
      <Button
        variant="contained"
        startIcon={<AddIcon />}
        onClick={show}
        aria-haspopup="dialog"
        sx={
          phone
            ? {
                position: 'fixed',
                left: 16,
                right: 16,
                bottom: 'calc(68px + env(safe-area-inset-bottom, 0px))',
                minHeight: 52,
                zIndex: 'appBar',
                boxShadow: 6,
              }
            : { minHeight: 44, flexShrink: 0 }
        }
      >
        Add things
      </Button>
      {phone ? (
        <Drawer
          anchor="bottom"
          open={open}
          onClose={close}
          slotProps={{
            paper: {
              role: 'dialog',
              'aria-modal': true,
              'aria-labelledby': titleId,
              sx: { borderTopLeftRadius: 16, borderTopRightRadius: 16, maxHeight: '92dvh', backgroundImage: 'none' },
            },
          }}
        >
          {panel}
        </Drawer>
      ) : (
        <Dialog open={open} onClose={close} fullWidth maxWidth="xs" aria-labelledby={titleId} slotProps={{ paper: { sx: { backgroundImage: 'none', border: 1, borderColor: 'divider', borderRadius: 4 } } }}>
          {panel}
        </Dialog>
      )}
    </>
  );
}
