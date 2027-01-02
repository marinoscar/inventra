import { useRef, type ChangeEvent } from 'react';
import { Button, Fab, useMediaQuery, useTheme } from '@mui/material';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useNavigate } from 'react-router-dom';

import { handOver } from '../capture/handoff';

/**
 * Capture: the main button, and on a phone a camera button that opens the
 * device's camera at once. `inline` keeps the plain button (the empty state).
 */
export function CaptureButton({ inline = false }: { inline?: boolean }) {
  const { viewer } = usePlatformHost();
  const navigate = useNavigate();
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const camera = useRef<HTMLInputElement>(null);
  if (!viewer.hasPermission('capture:use')) return null;

  if (!phone || inline) {
    return (
      <Button component={RouterLink} to="/capture" variant="contained" startIcon={<PhotoCameraOutlinedIcon />} sx={{ minHeight: 44 }}>
        Capture
      </Button>
    );
  }
  const taken = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (!files.length) return;
    handOver(files);
    navigate('/capture');
  };
  // With AI off there is nothing to do with a photo here: the page says so.
  const open = () => (viewer.isFeatureEnabled('ai') ? camera.current?.click() : navigate('/capture'));
  return (
    <>
      <Fab
        color="primary"
        aria-label="Capture"
        onClick={open}
        sx={{ position: 'fixed', right: 16, bottom: 'calc(80px + env(safe-area-inset-bottom, 0px))', width: 64, height: 64 }}
      >
        <PhotoCameraOutlinedIcon />
      </Fab>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden data-testid="capture-camera" onChange={taken} />
    </>
  );
}
