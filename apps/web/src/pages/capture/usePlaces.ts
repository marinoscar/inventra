import { useCallback, useEffect, useMemo, useState } from 'react';
import { APP_SLUG } from '@app/shared';
import { usePlatformHost } from '@marinoscar/platform-web/core';

import { listPlaces, listProperties, type Place, type Property } from '../properties/api';
import { errorMessage } from '../properties/errors';
import { placeOptions } from './placeWords';

/** The household's properties and places, for finding one by name. */
export function usePlaces() {
  const { api, viewer } = usePlatformHost();
  const canRead = viewer.hasPermission('places:read');
  const [data, setData] = useState<Array<{ property: Property; places: Place[] }> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canRead) return;
    setError(null);
    try {
      const properties = await listProperties(api);
      setData(await Promise.all(properties.map(async (property) => ({ property, places: await listPlaces(api, property.id) }))));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [api, canRead]);

  useEffect(() => {
    void load();
  }, [load]);

  const options = useMemo(() => placeOptions(data ?? []), [data]);
  const properties = useMemo(() => (data ?? []).map((each) => each.property), [data]);
  return { options, properties, loaded: data !== null, error, load };
}

export type Places = ReturnType<typeof usePlaces>;

const LAST_KEY = `${APP_SLUG}.capture.lastPlace`;

/** The place last used on this device; where the next things start. */
export function lastPlaceId(): string | null {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}

export function rememberPlace(placeId: string | null) {
  if (!placeId) return;
  try {
    localStorage.setItem(LAST_KEY, placeId);
  } catch {
    // Storage is blocked: the next capture starts empty.
  }
}
