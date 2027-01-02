/**
 * The answer's event stream, with the wire rules of the platform's own: the
 * same headers, a `: ping` comment, and a signal that aborts when the person
 * goes away. The reply is taken over on the first frame, so what is refused
 * before it is an ordinary JSON error.
 */
import type { FastifyReply } from 'fastify';

import type { Emit } from './conversations.service';

const HEARTBEAT_MS = 15_000;

export function openAskStream(reply: FastifyReply) {
  const res = reply.raw;
  const gone = new AbortController();
  const onClose = () => {
    if (!res.writableFinished) gone.abort(new Error('Client disconnected'));
  };
  res.on('close', onClose);
  let heartbeat: NodeJS.Timeout | undefined;
  let opened = false;
  const write = (chunk: string) => {
    if (!res.destroyed && !res.writableEnded) res.write(chunk);
  };
  const emit: Emit = (event, data) => {
    if (!opened) {
      const headers = { ...reply.getHeaders() } as Record<string, string>;
      delete headers['content-length'];
      delete headers['content-type'];
      reply.hijack();
      opened = true;
      res.writeHead(200, {
        ...headers,
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      res.flushHeaders();
      heartbeat = setInterval(() => write(': ping\n\n'), HEARTBEAT_MS);
      heartbeat.unref?.();
    }
    write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  return {
    emit,
    signal: gone.signal,
    get opened() {
      return opened;
    },
    close() {
      clearInterval(heartbeat);
      res.off('close', onClose);
      if (opened && !res.writableEnded) res.end();
    },
  };
}
