// One capture as the server has it: loaded, and asked again while it changes.
import { useCallback, useEffect, useState } from 'react';
import { isPlatformApiError, usePlatformHost } from '@marinoscar/platform-web/core';

import { errorMessage } from '../../properties/errors';
import { getCapture, type Capture } from '../api';
import { isOpen, isReading, isWorking } from '../display';

const POLL_MS = [1500, 2000, 3000, 5000];

export function useCaptureData(id: string) {
  const { api } = usePlatformHost();
  const [capture, setCapture] = useState<Capture | null>(null);
  const [loadError, setLoadError] = useState<{ message: string; gone: boolean } | null>(null);

  const show = useCallback((next: Capture) => {
    setCapture(next);
    setLoadError(null);
  }, []);

  const load = useCallback(async () => {
    try {
      show(await getCapture(api, id));
    } catch (e) {
      const gone = isPlatformApiError(e) && e.status === 404;
      setLoadError({ message: gone ? 'This capture is not here.' : errorMessage(e), gone });
    }
  }, [api, id, show]);

  useEffect(() => {
    void load();
  }, [load]);

  // Looked at on the server; this screen only asks again.
  const polling = Boolean(capture) && (isWorking(capture!) || capture!.proposals.some((each) => isOpen(each) && (each.labelReading === 'reading' || each.web?.status === 'waiting' || isReading(each))));
  useEffect(() => {
    if (!polling) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const ask = async () => {
      // A missed poll is not a failure: the next one says.
      const next = await getCapture(api, id).catch(() => null);
      if (stopped) return;
      if (next) show(next);
      tries += 1;
      timer = setTimeout(() => void ask(), POLL_MS[Math.min(tries, POLL_MS.length - 1)]);
    };
    timer = setTimeout(() => void ask(), POLL_MS[0]);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [api, id, polling, show]);

  return { capture, show, load, loadError };
}
