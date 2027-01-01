import { REPO_URL } from '@app/shared';
import { Box, Chip, Link, List, ListItem, ListItemText, Typography } from '@mui/material';

/** A destination whose feature is not built yet: what it will do and where the work is tracked. */
export interface PlannedPageProps {
  title: string;
  /** One sentence: what a person will do here. */
  summary: string;
  /** What the first version includes. */
  includes: readonly string[];
  /** The GitHub epic that builds it. */
  epic: number;
}

/**
 * The placeholder of an MVP destination. It says plainly that nothing works yet
 * and never shows sample records, so nobody mistakes the skeleton for data.
 * Delete its use when the destination's epic ships the real page.
 */
export function PlannedPage({ title, summary, includes, epic }: PlannedPageProps) {
  return (
    <Box sx={{ maxWidth: 680 }}>
      <Chip label="Not built yet" size="small" color="warning" variant="outlined" sx={{ mb: 1.5 }} />
      <Typography variant="h4" component="h1">
        {title}
      </Typography>
      <Typography color="text.secondary" sx={{ mt: 1 }}>
        {summary}
      </Typography>
      <Typography variant="h6" component="h2" sx={{ mt: 4 }}>
        The first version
      </Typography>
      <List dense aria-label={`What ${title} will include`}>
        {includes.map((item) => (
          <ListItem key={item} disableGutters divider>
            <ListItemText primary={item} />
          </ListItem>
        ))}
      </List>
      <Link href={`${REPO_URL}/issues/${epic}`} target="_blank" rel="noopener noreferrer" sx={{ display: 'inline-block', mt: 2 }}>
        Follow the work in issue #{epic}
      </Link>
    </Box>
  );
}
