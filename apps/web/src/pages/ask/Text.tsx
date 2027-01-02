// The model's words as plain text, with bold and lists only. Nothing becomes a
// link, a picture or markup: links come from `sources`.
import { Box, Typography } from '@mui/material';

const bold = (line: string) =>
  line.split(/\*\*(.+?)\*\*/g).map((part, at) => (at % 2 ? <strong key={at}>{part}</strong> : part));

const ITEM = /^\s*([-*•]|\d+[.)])\s+/;

export function AnswerText({ text }: { text: string }) {
  const blocks: Array<{ list: 'ul' | 'ol' | null; lines: string[] }> = [];
  for (const line of text.split('\n')) {
    const mark = ITEM.exec(line)?.[1];
    const list = mark ? (/\d/.test(mark) ? 'ol' : 'ul') : null;
    const last = blocks.at(-1);
    if (!line.trim()) blocks.push({ list: null, lines: [] });
    else if (last && last.list === list && last.lines.length) last.lines.push(line.replace(ITEM, ''));
    else blocks.push({ list, lines: [line.replace(ITEM, '')] });
  }
  return (
    <Box sx={{ overflowWrap: 'anywhere' }}>
      {blocks
        .filter((block) => block.lines.length)
        .map((block, at) =>
          block.list ? (
            <Box key={at} component={block.list} sx={{ my: 0.5, pl: 3 }}>
              {block.lines.map((line, index) => (
                <Typography key={index} component="li">
                  {bold(line)}
                </Typography>
              ))}
            </Box>
          ) : (
            <Typography key={at} sx={{ whiteSpace: 'pre-wrap', mb: 0.5 }}>
              {bold(block.lines.join('\n'))}
            </Typography>
          ),
        )}
    </Box>
  );
}
