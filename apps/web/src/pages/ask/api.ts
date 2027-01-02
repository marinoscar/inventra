// The conversation routes (`/api/conversations`, `/api/proposed-changes`) and the
// answer's event stream. The API decides everything; this only carries it.
import type { PlatformApiClient } from '@marinoscar/platform-web/core';

import { API_BASE_URL, api as http } from '../../api';

export interface Step {
  index?: number;
  tool: string;
  label: string;
  outcome: 'ok' | 'error';
}

export interface Source {
  type: 'product' | 'asset' | 'lot' | 'place' | 'property' | 'movement' | 'capture';
  id: string;
  name?: string;
}

export interface Move {
  name: string;
  quantity: number;
  from: string[];
  to: string[];
  movementId: string;
  undoable: boolean;
}

export interface Change {
  index: number;
  command: { type: string; input?: Record<string, unknown> };
  subject: { name: string | null; productId?: string; assetId?: string; lotId?: string; placeId?: string };
  before?: { quantity?: number; unit?: string };
  after?: Record<string, unknown>;
  places?: { from?: string[]; to?: string[] };
  summary: string;
  problem?: string;
}

export interface Proposal {
  id: string;
  status: 'open' | 'confirmed' | 'dismissed' | 'expired';
  changes: Change[];
  movementIds: string[];
  expiresAt: string;
  updatedAt: string;
}

export interface AskMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status: 'streaming' | 'done' | 'stopped' | 'failed';
  errorCode?: string | null;
  sources?: Source[] | null;
  moves?: Move[] | null;
  attachments?: Array<{ evidenceId: string }> | null;
  steps?: Step[];
  proposals?: Proposal[];
}

export interface ConversationSummary {
  id: string;
  title: string;
  updatedAt: string;
}

export const listConversations = (api: PlatformApiClient) => api.get<{ items: ConversationSummary[] }>('/conversations?pageSize=20');
export const getConversation = (api: PlatformApiClient, id: string) =>
  api.get<ConversationSummary & { messages: AskMessage[] }>(`/conversations/${encodeURIComponent(id)}`);
export const stopAnswer = (api: PlatformApiClient, messageId: string) => api.post<void>(`/messages/${encodeURIComponent(messageId)}/stop`);

const proposal = (id: string) => `/proposed-changes/${encodeURIComponent(id)}`;
export const getProposal = (api: PlatformApiClient, id: string) => api.get<Proposal>(proposal(id));
export const editProposal = (api: PlatformApiClient, id: string, edits: Array<Record<string, unknown>>) => api.patch<Proposal>(proposal(id), { edits });
export const confirmProposal = (api: PlatformApiClient, id: string, updatedAt: string) => api.post<Proposal>(`${proposal(id)}/confirm`, { updatedAt });
export const dismissProposal = (api: PlatformApiClient, id: string) => api.post<Proposal>(`${proposal(id)}/dismiss`);

/** What the API refused with, whether it came as a response or a thrown client error. */
export interface Refusal {
  status?: number;
  code?: string;
  message?: string;
  details?: { reason?: string; proposal?: Proposal; problems?: Array<{ index: number; problem: string }> };
}

export const isAiOff = (error: unknown) => (error as Refusal)?.details?.reason === 'AI_DISABLED';

export interface Frame {
  event: 'start' | 'step' | 'delta' | 'proposal' | 'done' | 'error';
  data: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

/** The connection ended before the answer did. */
export class ConnectionLost extends Error {}

/**
 * Sends a message and hands every frame of the answer to `onFrame`. The
 * platform client cannot stream, so this uses `fetch` with the same token and
 * one refresh. Rejects with a `Refusal` before the stream, and with
 * `ConnectionLost` when the stream ends without `done`.
 */
export async function sendMessage(
  conversationId: string,
  body: { text: string; evidenceIds?: string[] },
  onFrame: (frame: Frame) => void,
  signal: AbortSignal,
): Promise<void> {
  const post = () => {
    const token = http.getAccessToken();
    return fetch(`${API_BASE_URL}/conversations/${encodeURIComponent(conversationId)}/messages`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      signal,
    });
  };
  let response: Response;
  try {
    response = await post();
    if (response.status === 401 && (await http.refreshToken())) response = await post();
  } catch {
    throw new ConnectionLost();
  }
  if (!response.ok || !response.body) {
    const refused = (await response.json().catch(() => ({}))) as Refusal;
    throw { ...refused, status: response.status } satisfies Refusal;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let done = false;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop()!;
      for (const block of blocks) {
        const event = /^event: (.*)$/m.exec(block)?.[1] as Frame['event'] | undefined;
        const data = /^data: (.*)$/m.exec(block)?.[1];
        if (!event || !data) continue;
        onFrame({ event, data: JSON.parse(data) });
        if (event === 'done') done = true;
      }
    }
  } catch {
    throw new ConnectionLost();
  }
  if (!done) throw new ConnectionLost();
}
