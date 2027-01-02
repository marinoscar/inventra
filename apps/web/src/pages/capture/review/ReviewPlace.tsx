// "All go in Garage" on a review, and changing it (phone-place-review.png).
import { useState } from 'react';
import { Box, Button } from '@mui/material';

import { GoesInCard } from '../GoesInCard';
import { WhereField } from '../WhereField';
import { action } from './Shell';
import { placeSummary } from './summary';
import type { ReviewState } from './useReview';

export function ReviewPlace({ r }: { r: ReviewState }) {
  const [changing, setChanging] = useState(false);
  const { name, property } = placeSummary(r);
  if (!name && !changing) return null;
  return (
    <GoesInCard title={`All go in ${name}`} detail={property} onChange={() => setChanging(true)}>
      {changing ? (
        <>
          <WhereField label="All go in" places={r.places} value={r.place} onChange={r.setWhere} known={r.capture.place} />
          <Box sx={{ textAlign: 'right', mt: 1 }}>
            <Button disabled={r.place.unresolved} onClick={() => setChanging(false)} sx={action}>
              Done
            </Button>
          </Box>
        </>
      ) : undefined}
    </GoesInCard>
  );
}
