# Notion on demand

Build from the verified wallee-v1.18.0-rc.1 application and its component-lock.json. Install the isolated dependency with `npm ci --prefix packages/shared/src/mcp/notion-v2 --ignore-scripts --workspaces=false`. Run `node scripts/personal-build-notion-candidate.mjs BASE_APP NEW_DIRECTORY wallee-v1.19.0-rc.1 BASE_LOCK`.

The official Notion URL uses the negotiated SDK. Other endpoints keep their existing client. In default Pi sessions Notion tools load via tool_search. Existing explicit discovery overrides remain available. Session-scoped cached text is compared against a fresh read. A local revision deduplicates model input only. No remote conditional-write guarantee is assumed. After page changes, fetch the relevant selection again. Check partial-update warnings and asynchronous status before relying on the result. Full replacement requires a complete read. Pages too large for the snapshot limit, unsupported wrappers or incomplete results cannot be patched through this guard.

## Offline checks

Use the bundled Bun. Set CRAFT_PI_TEST_BUNDLE to the absolute path of each packaged pi-agent-server/index.js. Run `bun test packages/pi-agent-server/src/managed-transport.integration.test.ts -t 'Notion first'` with CRAFT_NOTION_CONTROL=1 only for the original application. Capture stdout and stderr separately per run into base.log and after.log. Run `CRAFT_BUDGET=1 bun test packages/shared/src/mcp/notion-pages.test.ts` into local.log. Run `python3 scripts/personal-notion-budget.py base.log after.log local.log`. This compares synthetic declarations and synthetic page results, excluding other tools and the model's system prompt. The integration fixture only permits loopback connections.
