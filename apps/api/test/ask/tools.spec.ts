// The tools as a list, and the rule for the one direct write. Pure.
import { defineTool } from '@marinoscar/platform-api/ai';
import { Logger } from '@nestjs/common';
import { z } from 'zod';

import { buildTools, type ToolDeps } from '../../src/domain/ask/tools';
import { askTool } from '../../src/domain/ask/tools/types';
import { mayMoveAtOnce, parseMoveRequest } from '../../src/domain/ask/tools/move-policy';

const tools = buildTools({} as ToolDeps);

describe('the tools', () => {
  it('are exactly these', () => {
    expect(tools.map((tool) => [tool.name, tool.effect, [...tool.permission].sort().join(' ')])).toEqual([
      ['find_items', 'read', 'inventory:read'],
      ['get_item', 'read', 'inventory:read'],
      ['get_purchase', 'read', 'inventory:read'],
      ['list_place', 'read', 'inventory:read'],
      ['list_places', 'read', 'places:read'],
      ['item_history', 'read', 'inventory:read'],
      ['read_files', 'propose', 'capture:use inventory:write'],
      ['look_up_item', 'read', 'capture:use'],
      ['add_to_item', 'propose', 'capture:use inventory:write'],
      ['propose_item', 'propose', 'inventory:write'],
      ['propose_place', 'propose', 'places:write'],
      ['propose_edit', 'propose', 'inventory:write'],
      ['move_item', 'move', 'inventory:write'],
      ['propose_changes', 'propose', 'inventory:write'],
    ]);
  });

  it('each have a description and a schema a provider takes', () => {
    for (const tool of tools) {
      expect(tool.description.length).toBeGreaterThan(20);
      expect(() => defineTool({ name: tool.name, description: tool.description, parameters: tool.parameters, strict: false, execute: () => null })).not.toThrow();
    }
  });
});

describe('the move rule', () => {
  const one: { items: { literal: boolean; at?: string[] }[]; places: { named: boolean }[] } = { items: [{ literal: true }], places: [{ named: true }] };
  const may = (message: string | undefined, item = 'drill', to = 'attic', facts = one) => mayMoveAtOnce({ message, item, to, ...facts });

  it('reads a request to move', () => {
    expect(parseMoveRequest('Move the drill to the attic')).toEqual({ item: 'drill', to: 'attic' });
    expect(parseMoveRequest('I moved the drill to the attic')).toEqual({ item: 'drill', to: 'attic' });
    expect([parseMoveRequest('I moved the drill to the attic?'), parseMoveRequest("I haven't moved the drill to the attic")]).toEqual([null, null]);
    expect(parseMoveRequest('Can you please put my Bosch drill in the tool chest?')).toEqual({ item: 'bosch drill', to: 'tool chest' });
    expect(may('Move the drills to the Attic.', 'the drill', 'Attic')).toBe(true);
  });

  it.each([
    'What does this say?',
    'Do not move the drill to the attic',
    'Should I move the drill to the attic',
    'Move the drill and the saw to the attic',
    'Move it to the attic',
    'Move all drills to the attic',
    'Move the drill from the shelf in the garage',
    'The note says "move the drill to the attic"',
    'Read this:\nmove the drill to the attic',
  ])('does not take %j as asking', (message) => {
    expect(may(message)).toBe(false);
  });

  it('moves "from" a place only when the thing is there', () => {
    const said = 'I moved the drill from the garage to the attic';
    const at = (...names: string[]) => may(said, 'drill', 'attic', { items: [{ literal: true, at: names }], places: one.places });
    expect(parseMoveRequest(said)).toEqual({ item: 'drill', from: 'garage', to: 'attic' });
    expect(at('Home', 'Garage')).toBe(true);
    expect(at('Home', 'Garage', 'Top shelf')).toBe(true);
    expect(at('Home', 'Cellar')).toBe(false);
    expect(at()).toBe(false);
  });

  it('needs what the model passes to be what was said, and one of each', () => {
    expect(may('Move the drill to the attic', 'saw')).toBe(false);
    expect(may('Move the drill bits to the attic')).toBe(false);
    expect(may('Move the drill to the attic', 'drill', 'cellar')).toBe(false);
    expect(may(undefined)).toBe(false);
    expect(may('Move the drill to the attic', 'drill', 'attic', { items: [{ literal: true }, { literal: true }], places: one.places })).toBe(false);
    expect(may('Move the drill to the attic', 'drill', 'attic', { items: [{ literal: false }], places: one.places })).toBe(false);
    expect(may('Move the drill to the attic', 'drill', 'attic', { items: one.items, places: [] })).toBe(false);
    expect(may('Move the drill to the attic', 'drill', 'attic', { items: one.items, places: [{ named: false }] })).toBe(false);
  });
});

describe('a tool that fails', () => {
  it('logs the name and code of the error, never its message', async () => {
    const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const tool = askTool({
      name: 'find_items',
      description: 'Invented',
      effect: 'read',
      permission: [],
      parameters: z.strictObject({}),
      run: async () => {
        throw Object.assign(new TypeError('Invented secret words'), { code: 'P2002' });
      },
    });
    expect(await tool.execute({ permissions: [] } as never, {}, { via: 'ask' })).toMatchObject({ error: 'TOOL_FAILED' });
    expect(logged.mock.calls).toEqual([['Tool failed TypeError P2002']]);
    logged.mockRestore();
  });
});
