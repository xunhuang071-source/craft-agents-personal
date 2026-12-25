import { execFile } from 'node:child_process';
import { mkdir, writeFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { CONFIG_DIR } from '../../../config/paths.ts';
import { AntigravitySession } from './acp-session.ts';
import { findAntigravityCli } from './acp-transport.ts';

export const antigravityProfileDirectory = join(CONFIG_DIR, 'antigravity-acp');
const environmentKeys = [
  'HOME', 'USER', 'LOGNAME', 'PATH', 'SHELL', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR',
  'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy',
  'all_proxy', 'no_proxy', 'SSL_CERT_FILE', 'SSL_CERT_DIR',
];

export async function antigravityEnvironment(): Promise<NodeJS.ProcessEnv> {
  const settingsDirectory = join(antigravityProfileDirectory, 'antigravity-cli');
  await mkdir(settingsDirectory, { recursive: true, mode: 0o700 });
  const settingsPath = join(settingsDirectory, 'settings.json');
  const settings = {
    agentMode: '',
    toolPermission: 'strict',
    permissions: { ask: ['write_file(*)', 'command(*)', 'execute_url(*)', 'mcp(*)'] },
  };
  try {
    await writeFile(settingsPath, JSON.stringify(settings), { flag: 'wx', mode: 0o600 });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    if (await readFile(settingsPath, 'utf8') !== JSON.stringify(settings)) {
      throw new Error('The Craft Antigravity permission profile has changed. Restore its generated settings before connecting.');
    }
  }
  const env: NodeJS.ProcessEnv = {};
  for (const key of environmentKeys) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return env;
}

export async function inspectAntigravity(appVersion: string): Promise<{
  version: string;
  models: Array<{ id: string; name: string; thinkingLevels?: string[] }>;
}> {
  const executable = findAntigravityCli();
  if (!executable) throw new Error('Install the official Antigravity CLI first.');
  const environment = await antigravityEnvironment();
  const { stdout } = await promisify(execFile)(executable, ['--version'], { env: environment, timeout: 5000 });
  const version = stdout.match(/\b\d+\.\d+\.\d+\b/)?.[0];
  if (!version) throw new Error('Antigravity CLI did not report its version.');
  const [major = 0, minor = 0, patch = 0] = version.split('.').map(Number);
  if (major === 0 || (major === 1 && (minor < 5 || (minor === 5 && patch < 15)))) {
    throw new Error('Antigravity CLI 1.5.15 or later is required.');
  }
  const cwd = await mkdtemp(join(tmpdir(), 'craft-antigravity-catalog-'));
  try {
    const session = await AntigravitySession.open({ appVersion, cwd, executable, environment, profileDirectory: antigravityProfileDirectory });
    try {
      const models = [];
      const started = Date.now();
      for (const model of session.choices('model')) {
        let thinkingLevels: string[] | undefined;
        if (Date.now() - started < 6000) {
          try {
            await session.choose('model', model.value);
            thinkingLevels = session.choices('thought_level').map(x => x.value);
          } catch { /* An unavailable option must not hide the remaining catalog. */ }
        }
        models.push({ id: model.value, name: model.name, thinkingLevels });
      }
      return { version, models };
    } finally {
      await session.close();
    }
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
