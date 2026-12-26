import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

/** The Claude API key stays on this computer, in a file only its user can read. It is never sent to the page. */
export const keyFile = () => process.env.PLAN_MAISON_KEY_FILE || path.join(homedir(), '.config', 'plan-maison', 'claude-api-key');

export async function readApiKey(): Promise<string | null> {
  try { return (await readFile(keyFile(), 'utf8')).trim() || null; } catch { return null; }
}
export async function saveApiKey(key: string): Promise<void> {
  const file = keyFile();
  await mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  await writeFile(file, `${key}\n`, { mode: 0o600 });
  await chmod(file, 0o600); // an existing file keeps its old mode
}
export const deleteApiKey = () => rm(keyFile(), { force: true });
