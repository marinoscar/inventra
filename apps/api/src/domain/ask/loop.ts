/**
 * One answer: the tool loop of the AI slice, held to its limits and checked
 * afterwards. Knows nothing of storage or HTTP. It never rejects: whatever goes
 * wrong is the status and code of the answer.
 */
import { AiError, type AiDefinedTool, type AiPricing, type AiRequest, type AiUserClient } from '@marinoscar/platform-api/ai';

import { usageOf } from '../capture/capture.ai';
import type { ProposedChange } from './tools';

export const MAX_STEPS = 8;
export const MESSAGE_TIMEOUT_MS = 60_000;
export const NOT_CONFIRMED = 'I could not confirm that.';
const STEPS_RAN_OUT = 'I could not finish that. Ask about one thing at a time.';
const MAX_SOURCES = 20;

export type AnswerStatus = 'done' | 'stopped' | 'failed';

export interface Step {
  position: number;
  tool: string;
  label: string;
  durationMs: number;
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

export interface Answer {
  status: AnswerStatus;
  errorCode: string | null;
  content: string;
  sources: Source[];
  moves: Move[];
  proposals: ProposedChange[];
  steps: Step[];
  /** Null when no price is known for the model. */
  costUsd: number | null;
}

export interface AskLoop {
  client: Pick<AiUserClient, 'runTools'>;
  tools: AiDefinedTool[];
  instructions: string;
  input: AiRequest['input'];
  costLimitUsd: number;
  pricing?: AiPricing;
  /** Aborted by Stop, or by the person going away. */
  signal: AbortSignal;
  /** Asked before every tool: whether Stop was pressed where `signal` does not see it. */
  stopped?: () => Promise<boolean>;
  onStep?: (step: Step) => void;
  timeoutMs?: number;
}

const LABELS: Record<string, string> = {
  find_items: 'Searched your things',
  get_item: 'Looked at an item',
  get_purchase: 'Looked up a purchase',
  list_place: 'Looked in a place',
  list_places: 'Looked at your places',
  item_history: 'Read its history',
  read_files: 'Started reading the photos',
  move_item: 'Checked the move',
};

const NUMBER_WORDS =
  'two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|dozen';
const AMOUNT = new RegExp(`\\d|\\b(${NUMBER_WORDS})\\b|\\b(there (is|are)|you have|you've got) (one|no|none)\\b`, 'i');

export const namesAnAmount = (text: string): boolean => AMOUNT.test(text);

const ID_KEY = /^(product|asset|lot|place|property|movement|capture)Id$/;

/** Every id a tool answered with, and the name beside it. */
export function collectSources(result: unknown, into = new Map<string, Source>()): Map<string, Source> {
  if (Array.isArray(result)) result.forEach((each) => collectSources(each, into));
  else if (result && typeof result === 'object') {
    const record = result as Record<string, unknown>;
    const name = typeof record.name === 'string' ? record.name.slice(0, 200) : undefined;
    for (const [key, value] of Object.entries(record)) {
      const type = ID_KEY.exec(key)?.[1] as Source['type'] | undefined;
      if (type && typeof value === 'string') {
        if (!into.has(value)) into.set(value, { type, id: value, name });
      } else collectSources(value, into);
    }
  }
  return into;
}

class Halt extends Error {
  constructor(readonly status: AnswerStatus, readonly code: string | null) {
    super(code ?? status);
  }
}

export async function answer(loop: AskLoop): Promise<Answer> {
  const deadline = AbortSignal.timeout(loop.timeoutMs ?? MESSAGE_TIMEOUT_MS);
  const signal = AbortSignal.any([loop.signal, deadline]);
  const sources = new Map<string, Source>();
  const moves: Move[] = [];
  const proposals: ProposedChange[] = [];
  const steps: Step[] = [];
  let cost: number | null = null;
  let halted: Halt | null = null;
  /** Tools still running: a move that commits after Stop must still be in the answer, with its Undo. */
  const inFlight = new Set<Promise<unknown>>();
  const settled = () => Promise.allSettled([...inFlight]);

  const record = (tool: string, durationMs: number, outcome: Step['outcome'], moved = false) => {
    const label = moved ? 'Moved it' : (LABELS[tool] ?? (tool.startsWith('propose_') ? 'Prepared a change' : 'Used a tool'));
    const step: Step = { position: steps.length, tool: tool.slice(0, 60), label, durationMs, outcome };
    steps.push(step);
    loop.onStep?.(step);
  };

  const run = async (defined: AiDefinedTool, args: Parameters<AiDefinedTool['execute']>[0], context: Parameters<AiDefinedTool['execute']>[1]) => {
    if (loop.signal.aborted || (await loop.stopped?.())) halted ??= new Halt('stopped', null);
    else if (deadline.aborted) halted ??= new Halt('failed', 'TIMEOUT');
    if (halted) throw halted;
    // Eight tool calls too, however many the model asked for in one round-trip.
    if (steps.length >= MAX_STEPS) return { error: 'STEP_LIMIT', message: 'No more steps. Answer with what you have.' };
    const started = Date.now();
    const result = (await defined.execute(args, context)) as {
      error?: string;
      moved?: Omit<Move, 'movementId'> & { movementId: string };
      proposal?: { changes: ProposedChange[] };
    };
    if (!result?.error) {
      collectSources(result, sources);
      if (result?.moved) moves.push(result.moved);
      if (result?.proposal) proposals.push(...result.proposal.changes);
    }
    record(defined.tool.name, Date.now() - started, result?.error ? 'error' : 'ok', Boolean(result?.moved));
    return result;
  };

  const tools = loop.tools.map((defined): AiDefinedTool => ({
    ...defined,
    execute(args, context) {
      const running = run(defined, args, context);
      inFlight.add(running);
      return running.finally(() => inFlight.delete(running));
    },
  }));

  const finish = (status: AnswerStatus, errorCode: string | null, text: string): Answer => {
    const found = [...sources.values()].slice(0, MAX_SOURCES);
    const unconfirmed = status === 'done' && found.length === 0 && namesAnAmount(text);
    return {
      status,
      errorCode: unconfirmed ? 'UNCONFIRMED' : errorCode,
      content: unconfirmed ? NOT_CONFIRMED : text,
      sources: unconfirmed ? [] : found,
      moves,
      proposals,
      steps,
      costUsd: cost,
    };
  };

  try {
    signal.throwIfAborted();
    // A provider that ignores the signal must not hold the answer past Stop or the time limit.
    const aborted = new Promise<never>((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
    const pending: Promise<void>[] = [];
    const running = loop.client.runTools(
      {
        instructions: loop.instructions,
        input: loop.input,
        tools,
        maxSteps: MAX_STEPS,
        onStep: ({ response, calls }) => {
          // The price list answers at once for a listed model; the limit is checked before the next round-trip.
          const amount = loop.pricing?.costFor({
            provider: response.provider,
            modelId: response.model,
            operation: 'responses',
            requests: 1,
            inputTokens: response.usage.inputTokens ?? 0,
            outputTokens: response.usage.outputTokens ?? 0,
            reasoningTokens: response.usage.reasoningTokens ?? 0,
            cachedInputTokens: response.usage.cachedInputTokens ?? 0,
            units: {},
          });
          if (amount instanceof Promise) {
            pending.push(usageOf(loop.pricing, response).then((usage) => void (usage.costUsd != null && (cost = (cost ?? 0) + usage.costUsd))));
          } else if (amount?.currency === 'USD') cost = (cost ?? 0) + amount.amount;
          // A call the model made that ran no tool of ours: an unknown name or arguments it got wrong.
          for (const call of calls) {
            if (call.status === 'unknown_tool' || call.status === 'invalid_arguments') record(call.name, call.durationMs, 'error');
          }
          if (halted) throw halted;
          if (calls.length && cost !== null && cost > loop.costLimitUsd) throw new Halt('stopped', 'COST_LIMIT');
        },
      },
      { signal },
    );
    const done = await Promise.race([running, aborted]);
    await Promise.all(pending);
    await settled();
    if (halted) throw halted;
    if (loop.signal.aborted) return finish('stopped', null, '');
    if (done.stopReason === 'steps_exhausted') {
      return finish('done', 'STEP_LIMIT', STEPS_RAN_OUT);
    }
    return finish('done', null, done.final.outputText.trim());
  } catch (error) {
    await settled();
    // The loop reports a tool's throw as text to the model; `halted` keeps why.
    const why = halted ?? (error instanceof Halt ? error : null);
    if (why) return finish(why.status, why.code, '');
    if (loop.signal.aborted) return finish('stopped', null, '');
    if (deadline.aborted) return finish('failed', 'TIMEOUT', '');
    return finish('failed', AiError.isAiError(error) ? error.code : 'ASK_FAILED', '');
  }
}
