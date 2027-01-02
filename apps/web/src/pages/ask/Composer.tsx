// Words, photos, screenshots and PDFs: typed, chosen, pasted or dropped. Enter
// sends, Shift Enter makes a line. While an answer is written the arrow is Stop.
import { useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent } from 'react';
import { Box, Chip, IconButton, Paper, TextField, Typography, useMediaQuery, useTheme } from '@mui/material';
import { alpha } from '@mui/material/styles';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import AttachFileIcon from '@mui/icons-material/AttachFile';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import StopIcon from '@mui/icons-material/Stop';

import { useUploadQueue } from '../../uploads/useUploadQueue';

const square = { width: { xs: 44, sm: 48 }, height: { xs: 44, sm: 48 }, borderRadius: 3, flexShrink: 0 } as const;
const yellow = { bgcolor: '#ffd02e', color: '#211a00', '&:hover': { bgcolor: '#f2c00f' }, '&.Mui-disabled': { opacity: 0.4, bgcolor: '#ffd02e', color: '#211a00' } } as const;
const MAX_FILES = 10;

const accepted = (files: Iterable<File>) => Array.from(files).filter((file) => file.type.startsWith('image/') || file.type === 'application/pdf');

export function Composer({ busy, onSend, onStop }: { busy: boolean; onSend: (text: string, evidenceIds: string[]) => void; onStop: () => void }) {
  const theme = useTheme();
  const phone = useMediaQuery(theme.breakpoints.down('sm'));
  const [text, setText] = useState('');
  const camera = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const uploads = useUploadQueue();

  const add = (files: Iterable<File>) => {
    const chosen = accepted(files).slice(0, MAX_FILES - uploads.items.length);
    if (chosen.length) uploads.add(chosen);
  };
  const saved = uploads.items.every((item) => item.status === 'saved');
  const ready = saved && (text.trim() !== '' || uploads.items.length > 0);

  const send = () => {
    if (busy || !ready) return;
    const ids = uploads.items.flatMap((item) => (item.evidence ? [item.evidence.id] : []));
    onSend(text.trim(), ids);
    setText('');
    uploads.clear();
  };

  const keys = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  };
  const paste = (event: ClipboardEvent) => {
    const files = accepted(event.clipboardData.files);
    if (!files.length) return;
    event.preventDefault();
    add(files);
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    add(event.dataTransfer.files);
  };
  const choose = (input: HTMLInputElement) => {
    add(input.files ?? []);
    input.value = '';
  };

  return (
    <Paper
      variant="outlined"
      component="form"
      aria-label="Message"
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
      onDrop={drop}
      onDragOver={(event: DragEvent) => event.preventDefault()}
      sx={{ p: { xs: 0.75, sm: 1 }, borderRadius: 5, bgcolor: 'background.paper' }}
    >
      {uploads.items.length > 0 && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, pb: 1 }}>
          {uploads.items.map((item) => (
            <Chip
              key={item.id}
              label={item.status === 'failed' ? `${item.name}: not sent` : item.status === 'saved' ? item.name : `${item.name} ${item.progress}%`}
              color={item.status === 'failed' ? 'warning' : 'default'}
              onClick={item.status === 'failed' ? () => uploads.retry(item.id) : undefined}
              onDelete={() => uploads.remove(item.id)}
              sx={{ minHeight: 36, maxWidth: '100%' }}
            />
          ))}
          {uploads.items.some((item) => item.status === 'failed') && (
            <Typography variant="body2" color="warning" role="alert" sx={{ width: '100%' }}>
              A file was not sent. Tap it to try again, or remove it.
            </Typography>
          )}
        </Box>
      )}
      <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: { xs: 0.5, sm: 1 } }}>
        <IconButton aria-label="Take a photo" onClick={() => camera.current?.click()} sx={{ ...square, color: 'primary.main', bgcolor: alpha(theme.palette.primary.main, 0.18) }}>
          <PhotoCameraOutlinedIcon />
        </IconButton>
        <IconButton aria-label="Attach a file" onClick={() => picker.current?.click()} sx={square}>
          <AttachFileIcon />
        </IconButton>
        <TextField
          variant="standard"
          fullWidth
          multiline
          maxRows={5}
          placeholder={phone ? 'Ask, or say what happened' : 'Ask a question, say what happened, or drop a photo or document'}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={keys}
          onPaste={paste}
          // An empty field is one line: its height would otherwise be measured from the placeholder at full size.
          sx={{ alignSelf: 'center', '& textarea:placeholder-shown': { height: '1.4375em !important' }, '& textarea::placeholder': { fontSize: { xs: '0.75rem', sm: '1rem' } } }}
          slotProps={{ input: { disableUnderline: true }, htmlInput: { maxLength: 2000, 'aria-label': 'Ask a question, or say what happened' } }}
        />
        {busy ? (
          <IconButton aria-label="Stop" onClick={onStop} sx={{ ...square, ...yellow }}>
            <StopIcon />
          </IconButton>
        ) : (
          <IconButton type="submit" aria-label="Send" disabled={!ready} sx={{ ...square, ...yellow }}>
            <ArrowUpwardIcon />
          </IconButton>
        )}
      </Box>
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden data-testid="ask-camera" onChange={(event) => choose(event.target)} />
      <input ref={picker} type="file" accept="image/*,application/pdf" multiple hidden data-testid="ask-files" onChange={(event) => choose(event.target)} />
    </Paper>
  );
}
