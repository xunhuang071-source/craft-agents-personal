import type { ProxyToolDef } from '../../../mcp/mcp-pool.ts';
import type { LoadedSource } from '../../../sources/types.ts';

const EXPOSED_TOOL_BYTES = 12_000;
const SEARCH_RESULT_BYTES = 2_600;
const TURN_HINT_BYTES = 1_200;
const TOOL_NAME_PREFIX = 'mcp__';

const discoveryTools: ProxyToolDef[] = [
  {
    name: 'mcp__search_tools',
    description: 'Find enabled Craft tools. Use an exact name for its full argument schema, or source and task keywords to discover tools.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  },
  {
    name: 'mcp__call_tool',
    description: 'Run an enabled Craft tool by its exact name from the turn hints or tool search.',
    inputSchema: {
      type: 'object',
      properties: { name: { type: 'string' }, arguments: { type: 'object' } },
      required: ['name', 'arguments'],
    },
  },
];

export function listAntigravityTools(tools: ProxyToolDef[]): ProxyToolDef[] {
  const direct = [...tools, ...discoveryTools];
  return Buffer.byteLength(JSON.stringify(direct)) <= EXPOSED_TOOL_BYTES ? direct : discoveryTools;
}

const words = (text: string): string[] => [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])];

function toolNames(name: string): { source: string; operation: string } {
  const separator = name.indexOf('__', TOOL_NAME_PREFIX.length);
  if (separator === -1) return { source: '', operation: '' };
  return { source: name.slice(TOOL_NAME_PREFIX.length, separator), operation: name.slice(separator + 2) };
}

export function searchAntigravityTools(tools: ProxyToolDef[], query: string): string {
  const needle = query.trim().toLowerCase();
  if (!needle) return '[]';
  const exact = tools.find(tool => {
    const name = tool.name.toLowerCase();
    return name === needle || name.slice(TOOL_NAME_PREFIX.length) === needle;
  });
  if (exact) return JSON.stringify([exact]);
  const operationMatches = tools.filter(tool => toolNames(tool.name).operation.toLowerCase() === needle);
  if (operationMatches.length === 1) return JSON.stringify(operationMatches);

  const terms = words(needle);
  const ranked = tools.map(tool => {
    const { source, operation } = toolNames(tool.name);
    const nameWords = words(operation);
    const sourceWords = words(source);
    const description = tool.description.toLowerCase();
    const score = terms.reduce((total, term) => total + (nameWords.includes(term) ? 6
      : sourceWords.includes(term) ? 4 : description.includes(term) ? 1 : 0), 0);
    return { tool, score: score + (needle === operation.toLowerCase() ? 1000 : 0) };
  }).filter(entry => entry.score > 0).sort((left, right) => right.score - left.score);
  const found = ranked.slice(0, 4).map(({ tool }) => ({
    name: tool.name,
    description: tool.description.replace(/\s+/g, ' ').trim().slice(0, 145),
    inputSchema: undefined as ProxyToolDef['inputSchema'] | undefined,
  }));
  for (const [index, entry] of found.entries()) {
    entry.inputSchema = ranked[index]?.tool.inputSchema;
    if (Buffer.byteLength(JSON.stringify(found)) > SEARCH_RESULT_BYTES) entry.inputSchema = undefined;
  }
  return JSON.stringify(found);
}

// These are argument names and primitive types from the live schema, not a
// replacement schema. Complex contracts remain available by exact tool name.
function describeArguments(schema: ProxyToolDef['inputSchema']): string | undefined {
  if (schema.type !== 'object' || ['oneOf', 'anyOf', 'allOf', '$ref', 'if'].some(key => key in schema)) return;
  const properties = schema.properties;
  if (!properties || typeof properties !== 'object' || Array.isArray(properties)) return;
  const required = new Set(Array.isArray(schema.required) ? schema.required : []);
  const fields = Object.entries(properties).sort(([left], [right]) => Number(required.has(right)) - Number(required.has(left)));
  const parameters: string[] = [];
  for (const [name, field] of fields) {
    if (!/^[\w:-]{1,48}$/.test(name) || !field || typeof field !== 'object') {
      if (required.has(name)) return;
      continue;
    }
    const type = (field as Record<string, unknown>).type;
    if (typeof type !== 'string' || !['string', 'number', 'integer', 'boolean'].includes(type)) {
      if (required.has(name)) return;
      continue;
    }
    parameters.push(`${name}${required.has(name) ? '' : '?'}: ${type}`);
  }
  if (parameters.length > 8) return;
  return `{${parameters.join(', ')}}`;
}

// Infer the requested source and operation from the message, including URL host
// labels. A new source uses the same metadata and never needs a built-in entry.
export function antigravityTurnToolHints(
  message: string,
  tools: ProxyToolDef[],
  sources: LoadedSource[],
): string {
  const task = message.toLowerCase();
  const terms = words(task);
  const read = /读取|读一下|打开|查看|读出|读下|\b(?:read|open|fetch|retrieve|summarize)\b/.test(task) || /https?:\/\//.test(task);
  const search = /搜索|查找|检索|\b(?:search|find|lookup)\b/.test(task);
  const get = read || search || /获取|查一下|列出|\b(?:get|list)\b/.test(task);
  const sourceGuides = new Map(sources.map(source => [source.config.slug, source.guide?.raw ?? '']));
  const relevant = tools.flatMap(tool => {
    const { source, operation } = toolNames(tool.name);
    const name = tool.name.toLowerCase();
    const operationName = operation.toLowerCase();
    const explicit = task.includes(name) || (operationName.length >= 5 && task.includes(operationName));
    if (!explicit && (!source || !words(source).every(term => terms.includes(term)))) return [];
    const nameWords = words(operation);
    const guide = sourceGuides.get(source) ?? '';
    // A source may document a read-only setup tool for each session. Discover
    // the exact name from that guide instead of embedding a provider tool name.
    const setup = /^(?:\w+[-_])?(?:get|list)[-_]/i.test(operation) && guide.split('\n').some(line => {
      const rule = line.trim().replace(/^[-*+]\s+/, '');
      return rule.includes('`' + operation + '`') && (/^(?:在)?每(?:个|次)会话(?:中)?调用/.test(rule)
        || /^(?:call|run|invoke|use)\s+`[^`]+`\s+(?:once )?(?:in )?(?:each|every|per) session\b/i.test(rule));
    });
    const acceptsUrl = /https?:\/\//.test(task) && Object.hasOwn(tool.inputSchema.properties ?? {}, 'url');
    const score = explicit ? 100
      : setup ? 25
      : (read && nameWords.some(term => ['fetch', 'read', 'retrieve', 'open'].includes(term))) ? 20 + Number(acceptsUrl)
      : (search && nameWords.some(term => ['search', 'find', 'lookup'].includes(term))) ? 20
      : (get && nameWords.some(term => ['get', 'list'].includes(term))) ? 4 : 0;
    const args = score > 0 ? describeArguments(tool.inputSchema) : undefined;
    return args === undefined ? [] : [{ score, line: `${tool.name}: ${args}${setup ? ' (source guide: once per session)' : ''}` }];
  }).sort((left, right) => right.score - left.score);

  const selected = relevant.slice(0, 2).map(entry => entry.line).join('\n');
  if (!selected || Buffer.byteLength(selected) > TURN_HINT_BYTES) return '';
  return `<craft_tool_hints>\n${selected}\n</craft_tool_hints>`;
}
