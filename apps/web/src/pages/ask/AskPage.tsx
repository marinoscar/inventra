// `/`: say what you want or show it, see what happened, and act on it
// (docs/images/mock/agent.png, phone-agent.png). With AI off the search field
// takes the composer's place and the rest still works.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Container, IconButton, Menu, MenuItem, Paper, Stack, Typography } from '@mui/material';
import { visuallyHidden } from '@mui/utils';
import AddCommentOutlinedIcon from '@mui/icons-material/AddCommentOutlined';
import HistoryIcon from '@mui/icons-material/History';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router-dom';

import { listInventory, type InventoryList } from '../inventory/api';
import { CaptureButton } from '../inventory/CaptureButton';
import { newKey } from '../inventory/movementApi';
import { listProperties, type Property } from '../properties/api';
import { SearchField } from '../search/SearchField';
import {
  ConnectionLost,
  getConversation,
  isAiOff,
  listConversations,
  sendMessage,
  stopAnswer,
  type AskMessage,
  type ConversationSummary,
  type Frame,
  type Refusal,
} from './api';
import { Composer } from './Composer';
import { FirstRun, useFirstSteps } from './FirstRun';
import { JustAdded } from './JustAdded';
import { Message } from './Message';
import { NeedsAttention } from './NeedsAttention';

interface Household {
  properties: Property[];
  total: number;
  recent: InventoryList['items'];
  expiring: boolean;
}

function useHousehold(version: number): Household | null {
  const { api, viewer } = usePlatformHost();
  const inventory = viewer.hasPermission('inventory:read');
  const places = viewer.hasPermission('places:read');
  const [household, setHousehold] = useState<Household | null>(null);
  useEffect(() => {
    let current = true;
    void Promise.all([
      places ? listProperties(api).catch(() => []) : [],
      inventory ? listInventory(api, new URLSearchParams({ sort: '-added', pageSize: '3' })).catch(() => null) : null,
      inventory ? listInventory(api, new URLSearchParams({ expiringWithinDays: '30', pageSize: '1' })).catch(() => null) : null,
    ]).then(([properties, recent, expiring]) => {
      if (current) setHousehold({ properties, total: recent?.total ?? 0, recent: recent?.items ?? [], expiring: Boolean(expiring?.total) });
    });
    return () => {
      current = false;
    };
  }, [api, inventory, places, version]);
  return household;
}

const names = (all: string[]) => (all.length < 2 ? (all[0] ?? '') : `${all.slice(0, -1).join(', ')} and ${all.at(-1)}`);

function summary({ properties, total }: Household): string {
  const things = `${total} ${total === 1 ? 'thing' : 'things'}.`;
  return properties.length ? `${names(properties.map((property) => property.name))}. ${things}` : things;
}

const greeting = (hour = new Date().getHours()) => (hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening');

/** Three questions made from what the household really has. */
function examples({ recent, expiring }: Household): string[] {
  const [first, second] = recent;
  const place = recent.find((row) => row.places.length)?.places[0]?.path.at(-1);
  return [
    first && `Where is my ${first.name}?`,
    second && `How many ${second.name} do I have?`,
    expiring ? 'What expires soon?' : place && `What is in ${place}?`,
  ].filter((each): each is string => Boolean(each));
}

interface Sent {
  text: string;
  evidenceIds: string[];
}

export function AskPage() {
  const { api, viewer } = usePlatformHost();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const opened = params.get('c');
  const [refusedOff, setRefusedOff] = useState(false);
  const aiOff = !viewer.isFeatureEnabled('ai') || refusedOff;
  const canAsk = !aiOff && viewer.hasPermission('ask:use');

  const [messages, setMessages] = useState<AskMessage[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; retry?: Sent } | null>(null);
  const [announced, setAnnounced] = useState('');
  const [search, setSearch] = useState('');
  const [version, setVersion] = useState(0);
  const changed = useCallback(() => setVersion((at) => at + 1), []);
  const household = useHousehold(version);
  const firstSteps = useFirstSteps(`${version}:${busy}`);

  const conversation = useRef<string | null>(null);
  const answering = useRef<{ messageId?: string; abort: AbortController } | null>(null);
  const end = useRef<HTMLDivElement>(null);

  // A conversation named in the address is read once; the one being written is not.
  useEffect(() => {
    if (opened === conversation.current) return;
    answering.current?.abort.abort();
    conversation.current = opened;
    setMessages([]);
    setProblem(null);
    setBusy(false);
    if (!opened || !canAsk) return;
    getConversation(api, opened).then(
      (found) => conversation.current === opened && setMessages(found.messages),
      () => conversation.current === opened && setProblem({ text: 'That conversation could not be opened.' }),
    );
  }, [api, opened, canAsk]);
  useEffect(() => () => answering.current?.abort.abort(), []);

  useEffect(() => {
    if (messages.length) end.current?.scrollIntoView?.({ block: 'end' });
  }, [messages]);

  const send = useCallback(
    async (text: string, evidenceIds: string[] = []) => {
      const id = conversation.current ?? crypto.randomUUID?.() ?? newKey();
      conversation.current = id;
      setParams({ c: id }, { replace: true });
      const abort = new AbortController();
      const run: { messageId?: string; abort: AbortController } = { abort };
      answering.current = run;
      setBusy(true);
      setProblem(null);
      setAnnounced('');
      const key = newKey();
      const mine: AskMessage = { id: `${key}:you`, role: 'user', content: text, status: 'done', attachments: evidenceIds.map((evidenceId) => ({ evidenceId })) };
      const reply: AskMessage = { id: `${key}:answer`, role: 'assistant', content: '', status: 'streaming', steps: [], proposals: [] };
      setMessages((all) => [...all, mine, reply]);
      let current = reply;
      const update = (patch: Partial<AskMessage>) => {
        const was = current.id;
        current = { ...current, ...patch };
        const next = current;
        setMessages((all) => all.map((each) => (each.id === was ? next : each)));
      };
      const frame = ({ event, data }: Frame) => {
        if (event === 'start') run.messageId = data.messageId;
        if (event === 'step') update({ steps: [...(current.steps ?? []), data] });
        if (event === 'proposal') update({ proposals: [...(current.proposals ?? []), data] });
        if (event === 'delta') update({ content: current.content + data.text });
        if (event === 'done') {
          const message = data.message as AskMessage;
          update({ ...message, proposals: message.proposals ?? current.proposals });
          setAnnounced(message.content || (message.status === 'stopped' ? 'Stopped.' : 'That could not be answered.'));
          if (message.moves?.length) changed();
        }
      };
      try {
        await sendMessage(id, { text, ...(evidenceIds.length ? { evidenceIds } : {}) }, frame, abort.signal);
      } catch (error) {
        if (!abort.signal.aborted) {
          if (isAiOff(error)) {
            setRefusedOff(true);
          } else if (error instanceof ConnectionLost) {
            setProblem({ text: 'The connection was lost.', retry: { text, evidenceIds } });
            setAnnounced('The connection was lost.');
          } else {
            setProblem({ text: (error as Refusal).message ?? 'That was not sent.', retry: { text, evidenceIds } });
          }
        }
        // What arrived stays; nothing is still being written.
        if (current.status === 'streaming') update({ status: 'done' });
      }
      if (answering.current === run) {
        answering.current = null;
        setBusy(false);
      }
    },
    [setParams, changed],
  );

  const stop = () => {
    const run = answering.current;
    if (!run) return;
    // Before the answer has an id there is nothing to tell the server to stop but the request.
    if (run.messageId) void stopAnswer(api, run.messageId).catch(() => run.abort.abort());
    else run.abort.abort();
  };

  const [menu, setMenu] = useState<{ at: HTMLElement; items: ConversationSummary[] | null } | null>(null);
  const past = (at: HTMLElement) => {
    setMenu({ at, items: null });
    listConversations(api).then(
      (list) => setMenu((open) => open && { at, items: list.items }),
      () => setMenu((open) => open && { at, items: [] }),
    );
  };

  const started = messages.length > 0;
  const empty = household !== null && household.total === 0 && viewer.hasPermission('inventory:read');
  const side = (
    <Stack spacing={2}>
      <NeedsAttention version={version} />
      <JustAdded items={household?.recent ?? []} />
    </Stack>
  );

  return (
    <Container maxWidth="lg" disableGutters sx={{ p: { xs: 0, sm: 2, md: 4 }, pb: { xs: 0, md: 2 } }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, mb: 2 }}>
        {/* On a phone the greeting makes way for the conversation (phone-agent.png). */}
        <Box sx={{ flex: 1, minWidth: 0, visibility: { xs: started ? 'hidden' : 'visible', sm: 'visible' } }}>
          <Typography variant="h4" component="h1" sx={{ fontSize: { xs: '1.5rem', md: '2.125rem' } }}>
            {greeting()}
          </Typography>
          {household && (
            <Typography color="text.secondary" variant="body2" sx={{ overflowWrap: 'anywhere' }}>
              {summary(household)}
            </Typography>
          )}
        </Box>
        {canAsk && (
          <>
            <IconButton aria-label="Past conversations" onClick={(event) => past(event.currentTarget)} sx={{ width: 44, height: 44 }}>
              <HistoryIcon />
            </IconButton>
            <IconButton aria-label="New conversation" disabled={!started} onClick={() => setParams({})} sx={{ width: 44, height: 44 }}>
              <AddCommentOutlinedIcon />
            </IconButton>
          </>
        )}
        <Box sx={{ display: { xs: 'none', sm: 'block' } }}>
          <CaptureButton inline />
        </Box>
      </Box>
      <Menu anchorEl={menu?.at} open={Boolean(menu)} onClose={() => setMenu(null)} slotProps={{ paper: { sx: { maxWidth: 'min(90vw, 420px)' } } }}>
        {!menu?.items && <MenuItem disabled>Loading</MenuItem>}
        {menu?.items?.length === 0 && <MenuItem disabled>No past conversations</MenuItem>}
        {menu?.items?.map((item) => (
          <MenuItem
            key={item.id}
            selected={item.id === opened}
            onClick={() => {
              setMenu(null);
              setParams({ c: item.id });
            }}
            sx={{ minHeight: 44 }}
          >
            <Typography noWrap>{item.title}</Typography>
          </MenuItem>
        ))}
      </Menu>

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) 340px' }, gap: 2, alignItems: 'start' }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minHeight: { xs: 'calc(100dvh - 220px)', md: 'calc(100dvh - 200px)' } }}>
          {!started && firstSteps && (
            <FirstRun steps={firstSteps} version={version} thing={household?.recent[0]?.name} onAsk={(question) => void (canAsk && send(question))} />
          )}
          {/* On a phone these come first, and fold away once a conversation starts. */}
          {!started && <Box sx={{ display: { xs: 'block', md: 'none' } }}>{side}</Box>}
          {started && (
            <Paper variant="outlined" component="section" aria-label="Conversation" sx={{ display: 'flex', flexDirection: 'column', gap: 2, p: { xs: 0, sm: 3 }, borderRadius: 3, borderWidth: { xs: 0, sm: 1 }, bgcolor: { xs: 'transparent', sm: 'background.paper' } }}>
              {messages.map((message) => (
                <Message key={message.id} message={message} onChanged={changed} />
              ))}
            </Paper>
          )}
          {!started && empty && !firstSteps && (
            <Alert severity="info" action={<Button component={RouterLink} to="/properties" color="inherit">Set up</Button>}>
              Nothing is recorded yet. Add your property and its places, then your things.
            </Alert>
          )}
          {!started && !firstSteps && canAsk && household && (
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1 }}>
              {examples(household).map((question) => (
                <Button key={question} variant="outlined" color="inherit" onClick={() => void send(question)} sx={{ minHeight: 44, textAlign: 'left' }}>
                  {question}
                </Button>
              ))}
            </Box>
          )}
          {problem && (
            <Alert
              severity="warning"
              action={
                problem.retry && (
                  <Button color="inherit" onClick={() => void send(problem.retry!.text, problem.retry!.evidenceIds)}>
                    Try again
                  </Button>
                )
              }
            >
              {problem.text}
            </Alert>
          )}
          <div ref={end} />
          <Box
            sx={{
              position: 'sticky',
              bottom: { xs: 'calc(64px + env(safe-area-inset-bottom, 0px))', md: 16 },
              mt: 'auto',
              pb: { xs: 1, md: 0 },
              bgcolor: 'background.default',
              zIndex: 1,
            }}
          >
            {canAsk ? (
              <Composer busy={busy} onSend={(text, ids) => void send(text, ids)} onStop={stop} />
            ) : (
              <>
                {aiOff && (
                  <Typography color="text.secondary" variant="body2" sx={{ mb: 1 }}>
                    AI is off, so questions cannot be answered here. Search still finds your things.
                  </Typography>
                )}
                <SearchField value={search} onChange={setSearch} onSubmit={() => navigate(search.trim() ? `/search?${new URLSearchParams({ q: search.trim() })}` : '/search')} />
              </>
            )}
          </Box>
        </Box>
        <Box sx={{ display: { xs: 'none', md: 'block' } }}>{side}</Box>
      </Box>
      <Box role="status" aria-live="polite" sx={visuallyHidden}>
        {announced}
      </Box>
    </Container>
  );
}
