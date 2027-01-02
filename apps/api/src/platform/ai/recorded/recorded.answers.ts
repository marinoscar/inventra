// The recorded answers: one JSON file each, found by feature and input. An
// input no file knows fails with its name. Nothing is ever called out.
//
//   { "feature": "<schema name>", "colors": [[r,g,b], ...], "output": { ... } }
//       A structured answer about photos, known by each photo's mean colour.
//   { "feature": "ask", "message": "...", "turns": [ { "calls": [[tool, args]] }, { "text": "..." } ] }
//       A conversation turn: one entry per round-trip to the model.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { FakeAiScriptedResponse } from '@marinoscar/platform-api/ai/testing';
import sharp from 'sharp';

type Colour = [number, number, number];
interface Recording {
  feature: string;
  colors?: Colour[];
  message?: string;
  output?: unknown;
  turns?: Array<{ calls?: Array<[string, object]>; text?: string }>;
}
interface Part {
  type: string;
  text?: string;
  url?: string;
}
interface Item {
  type: string;
  role?: string;
  content?: string | Part[];
}
export interface RecordedRequest {
  input: string | Item[];
  structuredOutput?: { name?: string };
  tools?: unknown[];
}

/** JPEG re-encoding moves a flat colour a little, never this much. */
const TOLERANCE = 12;

const parts = (item: Item): Part[] => (typeof item.content === 'string' ? [{ type: 'text', text: item.content }] : (item.content ?? []));

async function colourOf(url: string): Promise<Colour> {
  const bytes = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  const { channels } = await sharp(bytes).stats();
  return [0, 1, 2].map((at) => Math.round(channels[at]!.mean)) as Colour;
}

const same = (a: Colour[], b: Colour[]) =>
  a.length === b.length && a.every((colour, at) => colour.every((value, channel) => Math.abs(value - b[at]![channel]!) <= TOLERANCE));

function unknown(feature: string, input: string): Error {
  return new Error(`recorded AI: no recording for feature "${feature}", input ${input}`);
}

export function recordedAnswers(directory: string) {
  const recordings = readdirSync(directory)
    .filter((name) => name.endsWith('.json'))
    .map((name) => JSON.parse(readFileSync(join(directory, name), 'utf8')) as Recording);

  return async (request: RecordedRequest): Promise<FakeAiScriptedResponse> => {
    const items = typeof request.input === 'string' ? [{ type: 'message', role: 'user', content: request.input }] : request.input;
    const schema = request.structuredOutput?.name;

    if (!schema) {
      const feature = request.tools?.length ? 'ask' : 'text';
      const from = items.map((item) => item.type === 'message' && item.role === 'user').lastIndexOf(true);
      const message = from < 0 ? '' : parts(items[from]!).map((part) => part.text ?? '').join('');
      // How far this turn is: the model's earlier tool calls since the message.
      const round = items.slice(from + 1).filter((item) => item.type === 'function_call').length;
      const recording = recordings.find((each) => each.feature === feature && each.message === message);
      if (!recording?.turns) throw unknown(feature, JSON.stringify(message));
      let done = 0;
      const turn = recording.turns.find((each) => done++ === round);
      if (!turn) throw unknown(feature, `${JSON.stringify(message)} round ${round + 1}`);
      if (turn.calls) {
        return {
          output: turn.calls.map(([name, args], at) => ({ type: 'function_call' as const, callId: `recorded-${round}-${at}`, name, arguments: JSON.stringify(args) })),
          outputText: '',
        };
      }
      return { output: [{ type: 'message', text: turn.text! }], outputText: turn.text! };
    }

    const urls = items.flatMap(parts).flatMap((part) => (part.type === 'image' && part.url ? [part.url] : []));
    const colours = await Promise.all(urls.map(colourOf));
    const recording = recordings.find((each) => each.feature === schema && same(each.colors ?? [], colours));
    if (!recording) throw unknown(schema, `photos of colour ${JSON.stringify(colours)}`);
    return { outputText: JSON.stringify(recording.output) };
  };
}
