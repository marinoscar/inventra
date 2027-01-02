// Files shared into the installed app: the service worker keeps them (src/sw.ts)
// and sends the browser here, where they are taken once.
export const SHARE_CACHE = 'shared-files';

export async function takeShared(): Promise<File[]> {
  if (typeof caches === 'undefined') return [];
  try {
    const cache = await caches.open(SHARE_CACHE);
    const files: File[] = [];
    for (const request of await cache.keys()) {
      const response = await cache.match(request);
      await cache.delete(request);
      if (!response) continue;
      const blob = await response.blob();
      files.push(new File([blob], decodeURIComponent(response.headers.get('x-name') ?? 'shared'), { type: blob.type }));
    }
    return files;
  } catch {
    return [];
  }
}
