import { open, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

const MAX_BYTES = 40 * 1024 * 1024, NAMES = /\.(pdf|png|jpe?g|webp|gif)$/i;
export class PlanFileError extends Error {}

/** What a file is by its first bytes: nothing but a PDF or a picture is ever read into the editor. */
export function planFileType(head: Uint8Array): string | null {
  const text = Buffer.from(head).toString('latin1');
  if (text.slice(0, 1024).includes('%PDF-')) return 'application/pdf';
  if (text.startsWith('\x89PNG')) return 'image/png';
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (text.startsWith('GIF8')) return 'image/gif';
  return text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP' ? 'image/webp' : null;
}

/** Where people keep a plan they were sent. */
const usualFolders = () => ['Downloads', 'Desktop', 'Documents'].map(name => path.join(homedir(), name));

/** A path, `~/…`, a file:// address, or only the name of a file in Downloads, Desktop or Documents. */
export async function findPlanFile(given: string, folders = usualFolders()): Promise<string> {
  let name = given.trim();
  if (/^file:\/\//i.test(name)) { try { name = decodeURIComponent(new URL(name).pathname); } catch { /* taken as written */ } }
  if (name.startsWith('~/')) name = path.join(homedir(), name.slice(2));
  if (path.isAbsolute(name)) return name;
  if (/[\\/]/.test(name)) throw new PlanFileError('Give the full path of the file, or only its name when it is in Downloads, Desktop or Documents.');
  const found: { file: string; time: number }[] = [], wanted = name.normalize('NFC').toLowerCase();
  let recent: { name: string; time: number }[] = [];
  for (const folder of folders) for (const entry of await readdir(folder).catch(() => [] as string[])) {
    if (!NAMES.test(entry)) continue;
    const file = path.join(folder, entry), time = (await stat(file).catch(() => null))?.mtimeMs ?? 0;
    if (entry.normalize('NFC').toLowerCase() === wanted) found.push({ file, time }); else recent.push({ name: entry, time });
  }
  if (found.length) return found.sort((a, b) => b.time - a.time)[0].file;
  recent = recent.sort((a, b) => b.time - a.time).slice(0, 8);
  throw new PlanFileError(`No file named "${name}" in Downloads, Desktop or Documents.${recent.length ? ` The latest PDFs and pictures there: ${recent.map(r => `"${r.name}"`).join(', ')}.` : ''}`);
}

export async function readPlanFile(given: string, folders?: string[]): Promise<{ name: string; type: string; data: string }> {
  const file = await findPlanFile(given, folders);
  const handle = await open(file, 'r').catch((error: NodeJS.ErrnoException) => {
    throw new PlanFileError(error.code === 'EPERM' || error.code === 'EACCES' ? `This computer does not let the editor read "${file}". The user can move it into Downloads, or import it with Build → Import a plan.` : `"${file}" was not found.`);
  });
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new PlanFileError(`"${file}" is not a file.`);
    if (info.size > MAX_BYTES) throw new PlanFileError('The file is larger than 40 MB. Export a lighter one.');
    const bytes = await handle.readFile(), type = planFileType(bytes.subarray(0, 1024));
    if (!type) throw new PlanFileError(`"${path.basename(file)}" is neither a PDF nor a PNG, JPEG, WebP or GIF picture.`);
    return { name: path.basename(file), type, data: bytes.toString('base64') };
  } finally { await handle.close(); }
}
