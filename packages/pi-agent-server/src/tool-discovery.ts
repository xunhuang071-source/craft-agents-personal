import {
  createCodemodeExtension,
  createToolSearchExtension,
  type ExtensionAPI,
  type InlineExtension,
  type ToolDefinition,
} from '@earendil-works/pi-coding-agent';

export type ToolDiscoveryMode = 'direct' | 'search' | 'codemode';

export function resolveToolDiscoveryMode(value = process.env.CRAFT_PI_TOOL_DISCOVERY): ToolDiscoveryMode {
  return value === 'search' || value === 'codemode' ? value : 'direct';
}

export function createToolDiscovery(
  mode: Exclude<ToolDiscoveryMode, 'direct'>,
  isEnabledRead: (name: string) => boolean,
) {
  const toolName = mode === 'search' ? 'tool_search' : 'codemode';
  const native = mode === 'search' ? createToolSearchExtension() : createCodemodeExtension({ models: false });
  let api: ExtensionAPI;
  let registered = new Map<string, ToolDefinition>();

  const extension: InlineExtension = {
    name: 'craft-tool-discovery',
    hidden: true,
    factory(pi) {
      api = pi;
      native(pi);
      pi.on('tool_call', (event) => {
        if (event.parentToolCallId && !isEnabledRead(event.toolName)) {
          return { block: true, reason: 'Only currently enabled read-only source tools can run inside Codemode.' };
        }
      });
    },
  };

  return {
    extension,
    toolName,
    sync(tools: ToolDefinition[]) {
      const desired = new Map(tools.map(tool => [tool.name, tool]));
      for (const [name, previous] of registered) {
        if (!desired.has(name)) api.registerTool({ ...previous, exposure: 'hidden' });
      }
      for (const tool of tools) {
        if (JSON.stringify(registered.get(tool.name)) !== JSON.stringify(tool)) api.registerTool(tool);
      }
      registered = desired;
    },
  };
}
