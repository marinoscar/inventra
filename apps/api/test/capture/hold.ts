// Keeps a capture job waiting instead of running it: a job put off for a rate
// limit stays queued, so the capture stays `processing`, as while it runs.
import { RateLimitError, type Job } from '@marinoscar/platform-api/jobs';

export const hold = (handler: { prototype: { process(job: Job): Promise<void> } }): jest.SpyInstance =>
  jest.spyOn(handler.prototype, 'process').mockRejectedValue(new RateLimitError('held', 3_600_000));
