import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Box, Button, Dialog, IconButton, InputAdornment, List, ListItemButton, ListItemText, TextField, Typography } from '@mui/material';
import { alpha, type Theme } from '@mui/material/styles';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import SearchIcon from '@mui/icons-material/Search';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { useLocation, useNavigate } from 'react-router-dom';
import { visuallyHidden } from '@mui/utils';

import { amount, resultHref, where } from './ResultRow';
import { search, type SearchList } from './searchApi';

const PAGE_FIELD = 'find-field';
export const QUICK_RESULTS = 5;
export const QUICK_WAIT_MS = 200;

/** The rounded, yellow-edged field of the mocks; shared with the search by picture. */
export const fieldSx = {
  '& .MuiOutlinedInput-root': { borderRadius: 5, minHeight: { xs: 60, md: 64 }, pr: 1, bgcolor: 'action.hover' },
  '& .MuiOutlinedInput-notchedOutline': { borderColor: 'primary.main' },
  '& input::-webkit-search-cancel-button': { display: 'none' },
  // The mock's placeholders stay whole at 360 px.
  '& input::placeholder': { fontSize: { xs: '0.8125rem', sm: '1rem' } },
} as const;

const square = { width: 48, height: 48, borderRadius: 3 } as const;

/** The first image among chosen, dropped or pasted files. */
export const imageOf = (files: FileList | null | undefined) => Array.from(files ?? []).find((file) => file.type.startsWith('image/'));

interface FieldProps {
  id?: string;
  value: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
  /** Absent with AI off: there is no search by picture. */
  onPicture?: () => void;
  autoFocus?: boolean;
  onKeyDown?: (event: KeyboardEvent) => void;
  inputProps?: Record<string, unknown>;
}

/** Words or a whole sentence; Enter or the arrow searches, the camera searches by picture. */
export function SearchField({ id, value, onChange, onSubmit, onPicture, autoFocus, onKeyDown, inputProps }: FieldProps): ReactNode {
  return (
    <Box
      component="form"
      role="search"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <TextField
        id={id}
        type="search"
        placeholder="Search your things"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onKeyDown}
        fullWidth
        autoFocus={autoFocus}
        sx={fieldSx}
        slotProps={{
          htmlInput: { maxLength: 300, 'aria-label': 'Search your things', enterKeyHint: 'search', ...inputProps },
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon />
              </InputAdornment>
            ),
            endAdornment: (
              <InputAdornment position="end" sx={{ gap: 1 }}>
                {onPicture && (
                  <IconButton aria-label="Search by picture" onClick={onPicture} sx={{ ...square, color: 'primary.main', bgcolor: (theme: Theme) => alpha(theme.palette.primary.main, 0.18) }}>
                    <PhotoCameraOutlinedIcon />
                  </IconButton>
                )}
                {/* A phone's keyboard has its own search key; with no camera the arrow stays. */}
                <IconButton
                  type="submit"
                  aria-label="Search"
                  sx={{ ...square, display: { xs: onPicture ? 'none' : 'inline-flex', sm: 'inline-flex' }, bgcolor: '#ffd02e', color: '#211a00', '&:hover': { bgcolor: '#f2c00f' } }}
                >
                  <ArrowForwardIcon />
                </IconButton>
              </InputAdornment>
            ),
          },
        }}
      />
    </Box>
  );
}

const typing = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || /^(input|textarea|select)$/i.test(target.tagName));

/** The first results as the words are typed; Enter shows them all. */
function Quick({ onClose }: { onClose: () => void }) {
  const { api, viewer } = usePlatformHost();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [list, setList] = useState<(SearchList & { q: string }) | null>(null);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(-1);
  const picker = useRef<HTMLInputElement>(null);
  const q = text.trim();

  useEffect(() => {
    setActive(-1);
    setFailed(false);
    if (!q) return;
    // An answer for older words is dropped.
    let current = true;
    const timer = setTimeout(() => {
      search(api, new URLSearchParams({ q, pageSize: String(QUICK_RESULTS) }))
        .then((found) => current && setList({ ...found, q }))
        .catch(() => current && setFailed(true));
    }, QUICK_WAIT_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [api, q]);

  const found = q && list?.q === q ? list : null;
  const items = found?.items.slice(0, QUICK_RESULTS) ?? [];
  const go = (to: string, state?: unknown) => {
    onClose();
    navigate(to, { state });
  };
  const all = () => go(q ? `/search?${new URLSearchParams({ q })}` : '/search');
  const keys = (event: KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      // -1 is the field itself.
      setActive((at) => ((at + step + 1 + items.length + 1) % (items.length + 1)) - 1);
    }
    if (event.key === 'Enter' && items[active]) {
      event.preventDefault();
      go(resultHref(items[active]));
    }
  };

  return (
    <Box sx={{ p: 2 }}>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        hidden
        data-testid="quick-photo"
        onChange={(event) => {
          const photo = imageOf(event.target.files);
          if (photo) go('/search', { photo });
        }}
      />
      <SearchField
        value={text}
        onChange={setText}
        onSubmit={all}
        autoFocus
        onKeyDown={keys}
        onPicture={viewer.isFeatureEnabled('ai') ? () => picker.current?.click() : undefined}
        inputProps={{ role: 'combobox', 'aria-expanded': items.length > 0, 'aria-controls': 'quick-results', 'aria-activedescendant': active >= 0 ? `quick-${active}` : undefined }}
      />
      <Box aria-live="polite" role="status" sx={visuallyHidden}>
        {found ? `${found.total} ${found.total === 1 ? 'result' : 'results'}` : ''}
      </Box>
      {failed && <Typography sx={{ pt: 2 }}>The search did not run. Press Enter to try again.</Typography>}
      {found && found.total === 0 && (
        <Typography color="text.secondary" sx={{ pt: 2 }}>
          Nothing matches. Press Enter to add it.
        </Typography>
      )}
      <List id="quick-results" role="listbox" aria-label="First results" sx={{ pb: 0 }}>
        {items.map((item, at) => (
          <ListItemButton
            key={`${item.productId}:${item.assetId ?? ''}`}
            id={`quick-${at}`}
            role="option"
            aria-selected={at === active}
            selected={at === active}
            tabIndex={-1}
            onClick={() => go(resultHref(item))}
            sx={{ minHeight: 56, gap: 2 }}
          >
            <ListItemText primary={item.name} secondary={where(item)} sx={{ overflowWrap: 'anywhere' }} />
            <Typography>{amount(item)}</Typography>
          </ListItemButton>
        ))}
      </List>
      {q && (
        <Button fullWidth onClick={all} sx={{ minHeight: 44 }}>
          Show all{found ? ` ${found.total}` : ''}
        </Button>
      )}
    </Box>
  );
}

/** The search in the top bar of every page, opened with `/` or Ctrl K. */
export function TopSearch() {
  const { viewer } = usePlatformHost();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const allowed = viewer.hasPermission('inventory:read');
  const onFind = pathname === '/search';

  useEffect(() => {
    if (!allowed) return;
    const listen = (event: globalThis.KeyboardEvent) => {
      const slash = event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey;
      const ctrlK = event.key.toLowerCase() === 'k' && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey;
      if ((!slash && !ctrlK) || event.defaultPrevented || typing(event.target)) return;
      // Another dialog keeps the keyboard.
      if (document.querySelector('[role="dialog"]')) return;
      event.preventDefault();
      if (onFind) document.getElementById(PAGE_FIELD)?.focus();
      else setOpen(true);
    };
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, [allowed, onFind]);

  // The Find page has the field itself.
  if (!allowed || onFind) return null;
  return (
    <>
      <IconButton aria-label="Search your things" aria-keyshortcuts="/ Control+K" onClick={() => setOpen(true)} color="inherit" sx={{ width: 44, height: 44, display: { sm: 'none' } }}>
        <SearchIcon />
      </IconButton>
      <Button
        variant="outlined"
        color="inherit"
        aria-keyshortcuts="/ Control+K"
        onClick={() => setOpen(true)}
        startIcon={<SearchIcon />}
        sx={{ display: { xs: 'none', sm: 'inline-flex' }, justifyContent: 'flex-start', width: { sm: 240, md: 320 }, minHeight: 40, mr: 1, borderColor: 'divider', color: 'text.secondary' }}
      >
        Search your things
        <Box component="kbd" aria-hidden sx={{ ml: 'auto', px: 0.75, border: 1, borderColor: 'divider', borderRadius: 1, fontFamily: 'inherit' }}>
          /
        </Box>
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="sm" aria-label="Search your things" sx={{ '& .MuiDialog-container': { alignItems: 'flex-start' } }} slotProps={{ paper: { sx: { m: { xs: 1, sm: 4 }, width: '100%' } } }}>
        <Quick onClose={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

export { PAGE_FIELD };
