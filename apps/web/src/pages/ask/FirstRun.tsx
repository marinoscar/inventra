// The household's first steps, on the Ask screen until they are done or put off
// (docs/images/mock/phone-first-run.png). Their state comes from
// `GET /api/onboarding`, which reads what is really there; Settings, Getting
// started keeps them reachable after "Later".
import { useEffect, useRef, useState } from 'react';
import { Box, Button, LinearProgress, Link, Paper, Stack, Typography } from '@mui/material';
import ChatBubbleOutlineIcon from '@mui/icons-material/ChatBubbleOutlineOutlined';
import CheckIcon from '@mui/icons-material/Check';
import HomeWorkOutlinedIcon from '@mui/icons-material/HomeWorkOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import SearchIcon from '@mui/icons-material/Search';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { useOnboarding } from '@marinoscar/platform-web/onboarding/headless';
import { Link as RouterLink } from 'react-router-dom';

import { listPlaces, listProperties } from '../properties/api';

const ICONS: Record<string, typeof CheckIcon> = {
  'home.property': HomeWorkOutlinedIcon,
  'home.place': PlaceOutlinedIcon,
  'home.photo': PhotoCameraOutlinedIcon,
  'home.item': Inventory2OutlinedIcon,
  'home.ask': ChatBubbleOutlineIcon,
  'home.search': SearchIcon,
};
const COUNT = ['No', 'One', 'Two', 'Three', 'Four'];

/** The first steps still worth showing, or none: all done, "Later", or not read yet. */
export function useFirstSteps(changed: unknown) {
  const { state, refresh } = useOnboarding();
  // Read again whenever something was added or answered on this screen.
  const again = useRef(refresh);
  again.current = refresh;
  useEffect(() => {
    void again.current();
  }, [changed]);
  const steps = (state?.user.steps ?? []).filter((step) => step.id.startsWith('home.'));
  const show = !state?.settings.checklistDismissedAt && steps.some((step) => step.status !== 'done');
  return show ? steps : null;
}

interface Names {
  'home.property'?: string;
  'home.place'?: string;
  propertyId?: string;
}

/** The names shown under the household's finished steps. */
function useNames(version: unknown): Names {
  const { api, viewer } = usePlatformHost();
  const may = viewer.hasPermission('places:read');
  const [names, setNames] = useState<Names>({});
  useEffect(() => {
    if (!may) return;
    let current = true;
    void (async () => {
      const [property] = await listProperties(api);
      const places = property ? await listPlaces(api, property.id) : [];
      if (current) setNames({ 'home.property': property?.name, 'home.place': places[0]?.name, propertyId: property?.id });
    })().catch(() => undefined);
    return () => {
      current = false;
    };
  }, [api, may, version]);
  return names;
}

interface Props {
  steps: NonNullable<ReturnType<typeof useFirstSteps>>;
  version: unknown;
  /** Something the household has, for the search step. */
  thing?: string;
  /** Asks the question of the last step. */
  onAsk: (question: string) => void;
}

export function FirstRun({ steps, version, thing, onAsk }: Props) {
  const { dismissChecklist } = useOnboarding();
  const names = useNames(version);
  const next = steps.find((step) => step.status !== 'done');
  const done = steps.filter((step) => step.status === 'done').length;

  const target = (id: string): string => {
    if (id === 'home.property') return '/properties?add=property';
    if (id === 'home.place') return names.propertyId ? `/properties/${names.propertyId}?add=place` : '/properties?add=place';
    if (id === 'home.photo') return '/capture';
    if (id === 'home.item') return '/inventory/new';
    return thing ? `/search?${new URLSearchParams({ q: thing })}` : '/search';
  };
  const question = (detail: string | null) => detail?.replace(/^"|"$/g, '') ?? (thing ? `Where is my ${thing}?` : 'What do I have?');

  return (
    <Stack component="section" aria-labelledby="first-run-title" spacing={2}>
      <Box>
        <Typography color="text.secondary" variant="body2">
          Set up your home
        </Typography>
        <Typography id="first-run-title" variant="h5" component="h2" sx={{ fontWeight: 700 }}>
          {`${COUNT[steps.length] ?? steps.length} ${steps.length === 1 ? 'step' : 'steps'} to your first answer`}
        </Typography>
      </Box>
      <LinearProgress variant="determinate" value={(done / steps.length) * 100} aria-label="First steps" aria-valuetext={`${done} of ${steps.length} done`} sx={{ height: 8, borderRadius: 4 }} />
      <Paper variant="outlined" component="ol" sx={{ m: 0, px: 2, py: 0.5, borderRadius: 4, listStyle: 'none' }}>
        {steps.map((step) => {
          const finished = step.status === 'done';
          const Icon = finished ? CheckIcon : (ICONS[step.id] ?? CheckIcon);
          const name = finished && (step.id === 'home.property' || step.id === 'home.place') ? names[step.id] : undefined;
          const button = { minHeight: 44, flexShrink: 0 };
          return (
            <Box component="li" key={step.id} sx={{ display: 'flex', alignItems: 'center', gap: 2, py: 2, '& + &': { borderTop: 1, borderColor: 'divider' } }}>
              <Box sx={{ display: 'grid', placeItems: 'center', width: 48, height: 48, flexShrink: 0, borderRadius: 3, bgcolor: 'action.hover', color: finished ? 'primary.main' : 'text.secondary' }}>
                <Icon aria-hidden />
              </Box>
              <Box sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                <Typography sx={{ fontWeight: 600 }}>
                  {step.title}
                  {finished && <Box component="span" sx={{ position: 'absolute', clipPath: 'inset(50%)' }}>, done</Box>}
                </Typography>
                <Typography color="text.secondary" variant="body2">
                  {name ?? step.detail ?? step.description}
                </Typography>
              </Box>
              {step.id === next?.id &&
                (step.id === 'home.ask' ? (
                  <Button variant="contained" sx={button} onClick={() => onAsk(question(step.detail))}>
                    Start
                  </Button>
                ) : (
                  <Button variant="contained" sx={button} component={RouterLink} to={target(step.id)}>
                    Start
                  </Button>
                ))}
            </Box>
          );
        })}
      </Paper>
      {steps.some((step) => step.id === 'home.photo' && step.status !== 'done') && (
        <Typography color="text.secondary" variant="body2">
          No camera or AI?{' '}
          <Link component={RouterLink} to="/inventory/new" sx={{ display: 'inline-block', py: 1.5 }}>
            Add one item by hand instead.
          </Link>
        </Typography>
      )}
      <Button variant="outlined" color="inherit" fullWidth sx={{ minHeight: 48 }} onClick={() => void dismissChecklist()}>
        Later
      </Button>
    </Stack>
  );
}
