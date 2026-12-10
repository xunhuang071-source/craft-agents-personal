import { expect, test } from 'bun:test';
import type { ProxyToolDef } from '../../../mcp/mcp-pool.ts';
import type { LoadedSource } from '../../../sources/types.ts';
import { antigravityTurnToolHints, listAntigravityTools, searchAntigravityTools } from './tool-directory.ts';

const read: ProxyToolDef = {
  name: 'mcp__atlas__fetch-record',
  description: 'Read a record by identifier.',
  inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
};
const sessionSetup: ProxyToolDef = {
  name: 'mcp__atlas__list-features',
  description: 'List enabled features.',
  inputSchema: { type: 'object', properties: { revision: { type: 'string' } } },
};
const source = {
  config: { slug: 'atlas' },
  guide: { raw: '在每个会话调用 `list-features`。' },
} as LoadedSource;

const largeSchema = {
  type: 'object',
  properties: { payload: { type: 'string', description: 'Long parameter documentation. '.repeat(500) } },
};

test('keeps direct tools in a small catalog and keeps stable discovery when it grows', () => {
  const expectedDiscovery = ['mcp__search_tools', 'mcp__call_tool'];
  expect(listAntigravityTools([read]).map(tool => tool.name)).toEqual([read.name, ...expectedDiscovery]);
  expect(listAntigravityTools([{ ...read, inputSchema: largeSchema }]).map(tool => tool.name)).toEqual(expectedDiscovery);
  expect(listAntigravityTools([]).map(tool => tool.name)).toEqual(expectedDiscovery);
});

test('search returns a usable contract when it fits and the exact full contract on demand', () => {
  const large = { ...sessionSetup, inputSchema: largeSchema };
  const tools = [large, read];
  const broad = searchAntigravityTools(tools, 'atlas fetch');
  expect(Buffer.byteLength(broad)).toBeLessThanOrEqual(2600);
  expect(JSON.parse(broad)).toEqual([read, { name: large.name, description: large.description }]);
  expect(JSON.parse(searchAntigravityTools(tools, large.name))).toEqual([large]);
  expect(JSON.parse(searchAntigravityTools(tools, 'list-features'))).toEqual([large]);
});

test('derives bounded hints for an enabled fixture source from the task and its own guide', () => {
  const hints = antigravityTurnToolHints('读取 https://app.atlas.example/records/42', [sessionSetup, read], [source]);
  expect(hints).toContain('mcp__atlas__fetch-record: {id: string}');
  expect(hints).toContain('mcp__atlas__list-features: {revision?: string} (source guide: once per session)');
  expect(hints).not.toContain(read.description);
  expect(antigravityTurnToolHints('读取 https://app.atlas.example/records/42', [], [source])).toBe('');
  expect(antigravityTurnToolHints('请写一首诗', [sessionSetup, read], [source])).toBe('');
});

test('does not offer a simplified contract for a required complex argument', () => {
  const complex = { ...read, inputSchema: { type: 'object', properties: { input: { type: 'object' } }, required: ['input'] } };
  expect(antigravityTurnToolHints('读取 https://app.atlas.example/records/42', [complex], [source])).toBe('');
  expect(JSON.parse(searchAntigravityTools([complex], complex.name))).toEqual([complex]);
});
