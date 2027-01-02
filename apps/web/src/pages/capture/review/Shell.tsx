import type { ReactNode } from 'react';
import { Box, Container, IconButton, Stack, Typography, useMediaQuery, useTheme } from '@mui/material';
import ArrowBackIosNewIcon from '@mui/icons-material/ArrowBackIosNew';
import { useNavigate } from 'react-router-dom';

export const action = { minHeight: 44 } as const;
export const card = { p: { xs: 2, sm: 3 }, borderRadius: 3 } as const;
/** The two main buttons at the bottom of a phone. */
export const big = { minHeight: 52, borderRadius: 3 } as const;

export function useIsPhone() {
  const theme = useTheme();
  return useMediaQuery(theme.breakpoints.down('sm'));
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <Container maxWidth="xl" sx={{ py: { xs: 0, sm: 4 }, px: { xs: 0, sm: 2 } }}>
      {children}
    </Container>
  );
}

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  /** Where Back goes on a phone: a path, or what to do. */
  back?: string | (() => void);
}

export function PageHeader({ title, subtitle, actions, back = '/review' }: PageHeaderProps) {
  const phone = useIsPhone();
  const navigate = useNavigate();
  return (
    <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 2, flexWrap: 'wrap', mb: { xs: 2, sm: 3 } }}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5, minWidth: 0 }}>
        {phone && (
          <IconButton aria-label="Back" onClick={() => (typeof back === 'string' ? navigate(back) : back())} sx={{ width: 44, height: 44, ml: -1 }}>
            <ArrowBackIosNewIcon fontSize="small" />
          </IconButton>
        )}
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h4" component="h1" sx={{ overflowWrap: 'anywhere', fontSize: { xs: '1.35rem', sm: '2.125rem' } }}>
            {title}
          </Typography>
          {subtitle && <Typography color="text.secondary">{subtitle}</Typography>}
        </Box>
      </Stack>
      {actions && (
        <Stack direction="row" useFlexGap sx={{ gap: 1.5, flexWrap: 'wrap' }}>
          {actions}
        </Stack>
      )}
    </Stack>
  );
}

/** The main actions. On a phone they stay above the bottom navigation. */
export function BottomBar({ children }: { children: ReactNode }) {
  return (
    <Box
      sx={{
        position: { xs: 'sticky', sm: 'static' },
        bottom: 'calc(56px + env(safe-area-inset-bottom, 0px))',
        zIndex: 3,
        bgcolor: 'background.default',
        display: 'flex',
        gap: 1.5,
        py: 1.5,
        mt: 2,
      }}
    >
      {children}
    </Box>
  );
}
