// One message of the conversation: the person's words and files, or the answer
// with what it did, its record, its links and what can be done.
import { useEffect, useState } from 'react';
import { Box, Button, CircularProgress, Link, Paper, Typography } from '@mui/material';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import { usePlatformHost } from '@marinoscar/platform-web/core';
import { Link as RouterLink } from 'react-router-dom';

import { getEvidence, type Evidence } from '../../pictures/api';
import type { AskMessage, Source } from './api';
import { DoneRow, panel } from './Done';
import { ItemAnswerCard } from './ItemAnswerCard';
import { ProposedChangesCard } from './ProposedChangesCard';
import { AnswerText } from './Text';

const bubble = {
  alignSelf: 'flex-end',
  maxWidth: '85%',
  px: 2.5,
  py: 1.5,
  borderRadius: '20px 20px 4px 20px',
  bgcolor: 'action.selected',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
} as const;

function Attached({ evidenceId }: { evidenceId: string }) {
  const { api } = usePlatformHost();
  const [file, setFile] = useState<Evidence | null>(null);
  useEffect(() => {
    let current = true;
    getEvidence(api, evidenceId).then(
      (found) => current && setFile(found),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [api, evidenceId]);
  const pdf = file?.mimeType === 'application/pdf';
  const Shape = pdf ? DescriptionOutlinedIcon : ImageOutlinedIcon;
  return (
    <Paper elevation={0} sx={{ ...panel, alignSelf: 'flex-end', display: 'flex', alignItems: 'center', gap: 1.5, maxWidth: '85%' }}>
      <Shape aria-hidden />
      <Link component={RouterLink} to={`/evidence/${evidenceId}`} color="inherit" underline="hover" sx={{ overflowWrap: 'anywhere', py: 1 }}>
        {file?.title ?? (pdf ? 'PDF' : '1 photo')}
      </Link>
    </Paper>
  );
}

const href = ({ type, id }: Source): string | null => {
  switch (type) {
    case 'product':
      return `/inventory/products/${id}`;
    case 'asset':
      return `/inventory/assets/${id}`;
    case 'capture':
      return `/capture/${id}`;
    case 'place':
      return `/inventory?placeId=${id}`;
    case 'property':
      return `/properties/${id}`;
    default:
      return null;
  }
};

/** One link per record, by what it is called. */
function links(sources: Source[]) {
  const seen = new Set<string>();
  // A record without a name is only linked when nothing has one.
  const named = sources.filter((source) => source.name || source.type === 'capture');
  return (named.length ? named : sources).flatMap((source) => {
    const to = href(source);
    const label = source.type === 'capture' ? 'Review what the photos show' : (source.name ?? `This ${source.type}`);
    if (!to || seen.has(label)) return [];
    seen.add(label);
    return [{ to, label }];
  });
}

const FAILED: Record<string, string> = { TIMEOUT: 'That took too long.', COST_LIMIT: 'That grew too costly to finish. Ask about one thing at a time.' };

export function Message({ message, onChanged }: { message: AskMessage; onChanged: () => void }) {
  if (message.role === 'user') {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        {message.attachments?.map((file) => <Attached key={file.evidenceId} evidenceId={file.evidenceId} />)}
        {message.content && (
          <Typography component="div" sx={bubble}>
            {message.content}
          </Typography>
        )}
      </Box>
    );
  }

  const { moves = [], sources = [], proposals = [], steps = [] } = message;
  const streaming = message.status === 'streaming';
  const found = links(sources ?? []);
  const thing = (sources ?? []).find((source) => source.type === 'asset') ?? (sources ?? []).find((source) => source.type === 'product');
  const failed = message.status === 'failed' ? (FAILED[message.errorCode ?? ''] ?? 'That could not be answered.') : null;

  return (
    <Box component="article" aria-label="Answer" sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {moves?.map((move) => (
        <DoneRow
          key={move.movementId}
          title={`Moved ${move.name}`}
          detail={`${move.from.slice(1).join(', ') || move.from[0] || 'No place'} to ${move.to.slice(1).join(', ') || move.to[0]}`}
          movementIds={move.undoable ? [move.movementId] : []}
          onChanged={onChanged}
        />
      ))}
      {streaming && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, color: 'text.secondary' }}>
          <CircularProgress size={18} aria-hidden />
          <Typography>{steps.at(-1)?.label ?? 'Looking'}</Typography>
        </Box>
      )}
      {message.content && <AnswerText text={message.content} />}
      {message.status === 'stopped' && <Typography color="text.secondary">Stopped.</Typography>}
      {failed && <Typography color="warning">{failed}</Typography>}
      {!streaming && thing && !moves?.length && !proposals?.length && (
        <ItemAnswerCard
          productId={thing.type === 'product' ? thing.id : undefined}
          assetId={thing.type === 'asset' ? thing.id : undefined}
          onChanged={onChanged}
        />
      )}
      {proposals?.map((proposal) => <ProposedChangesCard key={proposal.id} proposal={proposal} onChanged={onChanged} />)}
      {!streaming && found.length > 0 && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2 }}>
          {found.map(({ to, label }) => (
            <Button key={to} component={RouterLink} to={to} size="small" startIcon={<DescriptionOutlinedIcon />} sx={{ minHeight: 44, px: 0.5, overflowWrap: 'anywhere', textAlign: 'left' }}>
              {label}
            </Button>
          ))}
        </Box>
      )}
    </Box>
  );
}
