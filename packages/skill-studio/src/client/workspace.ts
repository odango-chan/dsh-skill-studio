/**
 * Workspace Files access for Studio.
 *
 * Everything here talks to the native `remote.workspaceFiles` service and
 * validates its answer before the UI trusts it. The same read produces the
 * Source text and the Preview input, so both columns can never disagree about
 * the version they show.
 */
import {
  normalizeRelativePath,
  normalizeWorkspaceRoot,
  relativeFromWorkspaceAbsolute,
  toWorkspaceAbsolutePath,
  type PreviewKind,
  previewKindOf,
} from '../shared/paths.ts';
import { splitFrontmatter, summarize } from '../shared/frontmatter.ts';
/** One text page returned by `remote.workspaceFiles.read`. */
export interface WorkspaceFilePage {
  readonly offset: number;
  readonly lines: number;
  readonly text: string;
  readonly eof: boolean;
  readonly version: string;
}

/** The small Remote surface Studio consumes. */
export interface WorkspaceFilesRemote {
  list(sessionId: string, absolutePath: string, signal?: AbortSignal): Promise<unknown>;
  read(
    sessionId: string,
    absolutePath: string,
    options: { readonly offset: number; readonly limit: number },
    signal?: AbortSignal,
  ): Promise<unknown>;
}

/** A validated directory listing in workspace-relative terms. */
export interface WorkspaceDirectoryListing {
  readonly relativePath: string;
  readonly absolutePath: string;
  readonly entries: readonly WorkspaceEntry[];
  readonly truncated: boolean;
}

/** One direct child of a listed directory. */
export interface WorkspaceEntry {
  readonly name: string;
  readonly type: 'file' | 'directory' | 'other';
  readonly absolutePath: string;
  readonly relativePath: string;
}

/** Identity of one document as read; a late answer for another identity is discarded. */
export interface DocumentIdentity {
  readonly sessionId: string;
  readonly root: string;
  readonly relativePath: string;
  readonly version: string;
}

/** One consistent read of a text file. */
export interface WorkspaceDocument {
  readonly identity: DocumentIdentity;
  readonly text: string;
  readonly lineCount: number;
  readonly truncated: boolean;
  readonly previewKind: PreviewKind;
}

/** One consistent read of a file addressed by a Session-relative path. */
export interface SessionTextFile {
  readonly text: string;
  readonly lineCount: number;
  readonly version: string;
  readonly truncated: boolean;
}

/** One Skill entry point found in the Workspace. */
export interface SkillSummary {
  readonly relativePath: string;
  readonly absolutePath: string;
  readonly directory: string;
  readonly name: string;
  readonly description: string;
  readonly metadataError?: string;
}

/** Result of scanning the Workspace for SKILL.md files. */
export interface SkillDiscovery {
  readonly skills: readonly SkillSummary[];
  readonly truncated: boolean;
  readonly incomplete: boolean;
}

/** Reading limits keep one huge generated file from freezing the panel. */
export const PAGE_LINES = 1000;
export const MAX_FILE_LINES = 20_000;
export const METADATA_LINES = 200;
export const MAX_SKILLS = 200;
export const MAX_DIRECTORIES = 2_000;
export const MAX_DIRECTORY_ENTRIES = 20_000;
export const MAX_DIRECTORY_DEPTH = 16;
/**
 * Directories Studio never scans for Skills: dependency, build, cache, and VCS
 * trees are large, not authoring sources, and would spend the discovery caps.
 */
const SKIP_DIRECTORIES = new Set([
  'node_modules', '.git', '.hg', '.svn', 'dist', 'build', 'coverage', 'out',
  '__pycache__', '.venv', 'venv', '.tox', '.mypy_cache', '.pytest_cache',
  '.next', '.nuxt', '.turbo', '.cache', '.pnpm-store', '.npm-cache',
  '.yarn', '.idea', '.vscode',
]);

/** A stable code suitable for an error line, without leaking a stack trace. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? `${code}: ${error.message}` : error.message;
  }
  return String(error);
}

/** The Host's Remote result envelope, narrowed without trusting its shape. */
function unwrapRemote<T>(result: unknown, validate: (value: unknown) => value is T, what: string): T {
  if (!result || typeof result !== 'object' || typeof (result as { ok?: unknown }).ok !== 'boolean') {
    throw new Error(`DSH returned an invalid ${what} result`);
  }
  const envelope = result as { ok: boolean; value?: unknown; error?: unknown };
  if (!envelope.ok) {
    const remoteError = envelope.error;
    if (remoteError && typeof remoteError === 'object') {
      throw remoteError;
    }
    throw new Error(`DSH refused the ${what} request`);
  }
  if (!validate(envelope.value)) {
    throw new Error(`DSH returned an invalid ${what} payload`);
  }
  return envelope.value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isPage(value: unknown, expectedOffset: number, expectedLimit: number): value is WorkspaceFilePage {
  if (!isRecord(value)) return false;
  return typeof value.text === 'string'
    && Number.isSafeInteger(value.lines)
    && Number(value.lines) >= 0
    && Number(value.lines) <= expectedLimit
    && typeof value.eof === 'boolean'
    && typeof value.version === 'string'
    && Number(value.offset) === expectedOffset;
}

function isListing(value: unknown): value is {
  path: string;
  entries: readonly { name: string; type: 'file' | 'directory' | 'other' }[];
  truncated: boolean;
} {
  if (!isRecord(value)) return false;
  if (typeof value.path !== 'string' || typeof value.truncated !== 'boolean' || !Array.isArray(value.entries)) {
    return false;
  }
  return value.entries.every((entry) => isRecord(entry)
    && typeof entry.name === 'string'
    && (entry.type === 'file' || entry.type === 'directory' || entry.type === 'other'));
}

/** Read consecutive pages through one Session path and refuse a mix of versions. */
async function readPages(
  remote: WorkspaceFilesRemote,
  sessionId: string,
  path: string,
  signal: AbortSignal,
  maxLines: number,
): Promise<{ text: string; lineCount: number; version: string; truncated: boolean }> {
  const chunks: string[] = [];
  let offset = 1;
  let lineCount = 0;
  let version: string | undefined;
  let truncated = false;

  for (;;) {
    if (signal.aborted) throw signal.reason ?? new Error('The read was cancelled');
    const remaining = maxLines - lineCount;
    if (remaining <= 0) {
      truncated = true;
      break;
    }
    const limit = Math.min(PAGE_LINES, remaining);
    const page = unwrapRemote(
      await remote.read(sessionId, path, { offset, limit }, signal),
      (value): value is WorkspaceFilePage => isPage(value, offset, limit),
      'text page',
    );
    if (signal.aborted) throw signal.reason ?? new Error('The read was cancelled');
    if (version === undefined) version = page.version;
    else if (page.version !== version) {
      throw new Error('The file changed while it was being read');
    }
    if (page.lines > 0) chunks.push(page.text);
    lineCount += page.lines;
    if (page.eof) break;
    if (page.lines === 0) {
      throw new Error('DSH returned a text page with no progress');
    }
    offset += page.lines;
  }

  return { text: chunks.join('\n'), lineCount, version: version ?? '0', truncated };
}

/** Read a text file addressed by the Session's file path (relative or absolute). */
export async function readSessionTextFile(
  remote: WorkspaceFilesRemote,
  sessionId: string,
  path: string,
  signal: AbortSignal,
  maxLines = MAX_FILE_LINES,
): Promise<SessionTextFile> {
  return readPages(remote, sessionId, path, signal, maxLines);
}

/** Read one Workspace document into a consistent, preview-classified result. */
export async function readWorkspaceDocument(
  remote: WorkspaceFilesRemote,
  sessionId: string,
  root: string,
  relativePath: string,
  signal: AbortSignal,
  maxLines = MAX_FILE_LINES,
): Promise<WorkspaceDocument> {
  const relative = normalizeRelativePath(relativePath);
  const absolutePath = toWorkspaceAbsolutePath(root, relative);
  const page = await readPages(remote, sessionId, absolutePath, signal, maxLines);
  return {
    identity: {
      sessionId,
      root: normalizeWorkspaceRoot(root),
      relativePath: relative,
      version: page.version,
    },
    text: page.text,
    lineCount: page.lineCount,
    truncated: page.truncated,
    previewKind: previewKindOf(relative),
  };
}

/** List one directory by Workspace-relative path, validating every entry. */
export async function listWorkspaceDirectory(
  remote: WorkspaceFilesRemote,
  sessionId: string,
  root: string,
  relativePath: string,
  signal: AbortSignal,
): Promise<WorkspaceDirectoryListing> {
  const relative = relativePath === '' ? '' : normalizeRelativePath(relativePath);
  const absolutePath = relative === '' ? normalizeWorkspaceRoot(root) : toWorkspaceAbsolutePath(root, relative);
  const listing = unwrapRemote(
    await remote.list(sessionId, absolutePath, signal),
    isListing,
    'Workspace listing',
  );
  if (signal.aborted) throw signal.reason ?? new Error('The listing was cancelled');
  let reportedRelative: string | null;
  if (listing.path === '') {
    reportedRelative = '';
  } else {
    try {
      // The fixed Host reports the listed directory workspace-relative.
      reportedRelative = normalizeRelativePath(listing.path);
    } catch {
      // Some Host revisions answer with the absolute path the caller sent.
      reportedRelative = relativeFromWorkspaceAbsolute(root, listing.path);
    }
  }
  if (reportedRelative === null) {
    throw new Error('DSH listed a directory outside the Session Workspace');
  }
  const entries: WorkspaceEntry[] = [];
  for (const entry of listing.entries) {
    if (entry.name.length === 0 || entry.name === '.' || entry.name === '..'
      || entry.name.includes('/') || entry.name.includes('\\') || entry.name.includes('\u0000')) {
      continue;
    }
    const childRelative = relative === '' ? entry.name : relative + '/' + entry.name;
    entries.push({
      name: entry.name,
      type: entry.type,
      relativePath: childRelative,
      absolutePath: toWorkspaceAbsolutePath(root, childRelative),
    });
  }
  return {
    relativePath: reportedRelative,
    absolutePath,
    entries,
    truncated: listing.truncated,
  };
}

/** Read the metadata page of a SKILL.md for the empty-state Skill list. */
export async function readSkillSummary(
  remote: WorkspaceFilesRemote,
  sessionId: string,
  root: string,
  relativePath: string,
  signal: AbortSignal,
): Promise<SkillSummary> {
  const relative = normalizeRelativePath(relativePath);
  const directory = relative.includes('/') ? relative.slice(0, relative.lastIndexOf('/')) : '';
  const fallbackName = directory === '' ? 'Workspace Skill' : directory.slice(directory.lastIndexOf('/') + 1);
  const absolutePath = toWorkspaceAbsolutePath(root, relative);
  try {
    const page = unwrapRemote(
      await remote.read(sessionId, absolutePath, { offset: 1, limit: METADATA_LINES }, signal),
      (value): value is WorkspaceFilePage => isPage(value, 1, METADATA_LINES),
      'Skill metadata page',
    );
    const metadata = splitFrontmatter(page.text).metadata;
    const name = metadata.name?.trim() || fallbackName;
    const description = summarize(metadata.description ?? '', 220);
    return { relativePath: relative, absolutePath, directory, name, description };
  } catch (error) {
    if (signal.aborted) throw error;
    return {
      relativePath: relative,
      absolutePath,
      directory,
      name: fallbackName,
      description: '',
      metadataError: errorMessage(error),
    };
  }
}

interface QueueItem {
  readonly relativePath: string;
  readonly depth: number;
}

async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  mapper: (item: T) => Promise<R>,
  signal: AbortSignal,
): Promise<R[]> {
  const output = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    for (;;) {
      if (signal.aborted) throw signal.reason ?? new Error('The scan was cancelled');
      const index = next;
      next += 1;
      if (index >= items.length) return;
      output[index] = await mapper(items[index] as T);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return output;
}

/**
 * Scan the Workspace for SKILL.md entry points. Directories are listed one
 * level at a time through the native service, with explicit safety caps.
 */
export async function discoverSkills(
  remote: WorkspaceFilesRemote,
  sessionId: string,
  root: string,
  signal: AbortSignal,
): Promise<SkillDiscovery> {
  const queue: QueueItem[] = [{ relativePath: '', depth: 0 }];
  const visited = new Set<string>(['']);
  const skillPaths = new Set<string>();
  let directoryCount = 0;
  let entryCount = 0;
  let truncated = false;
  let incomplete = false;

  while (queue.length > 0) {
    if (signal.aborted) throw signal.reason ?? new Error('The scan was cancelled');
    if (directoryCount >= MAX_DIRECTORIES) {
      truncated = true;
      break;
    }
    const batch = queue.splice(0, Math.min(4, MAX_DIRECTORIES - directoryCount));
    directoryCount += batch.length;
    const results = await mapLimit(batch, 4, async (item) => {
      try {
        return { item, listing: await listWorkspaceDirectory(remote, sessionId, root, item.relativePath, signal) };
      } catch (error) {
        if (signal.aborted) throw error;
        return { item, error };
      }
    }, signal);

    const nextDirectories: QueueItem[] = [];
    for (const result of results) {
      if ('error' in result) {
        if (result.item.depth === 0) throw result.error;
        incomplete = true;
        continue;
      }
      const { listing, item } = result;
      if (listing.truncated) truncated = true;
      for (const entry of listing.entries) {
        entryCount += 1;
        if (entryCount > MAX_DIRECTORY_ENTRIES) {
          truncated = true;
          break;
        }
        if (entry.type === 'other') continue;
        if (entry.type === 'file') {
          if (entry.name.toLowerCase() === 'skill.md') skillPaths.add(entry.relativePath);
          continue;
        }
        if (SKIP_DIRECTORIES.has(entry.name.toLowerCase())) continue;
        if (item.depth >= MAX_DIRECTORY_DEPTH) {
          truncated = true;
          continue;
        }
        if (!visited.has(entry.relativePath)) {
          visited.add(entry.relativePath);
          nextDirectories.push({ relativePath: entry.relativePath, depth: item.depth + 1 });
        }
      }
      if (entryCount > MAX_DIRECTORY_ENTRIES) break;
    }
    queue.push(...nextDirectories);
    if (entryCount > MAX_DIRECTORY_ENTRIES) break;
  }

  if (queue.length > 0) truncated = true;
  const sortedPaths = [...skillPaths].sort((left, right) => {
    const a = left.toLowerCase();
    const b = right.toLowerCase();
    return a < b ? -1 : a > b ? 1 : left < right ? -1 : left > right ? 1 : 0;
  }).slice(0, MAX_SKILLS);
  const skills = await mapLimit(
    sortedPaths,
    4,
    (path) => readSkillSummary(remote, sessionId, root, path, signal),
    signal,
  );
  skills.sort((left, right) => {
    const a = left.name.toLowerCase();
    const b = right.name.toLowerCase();
    return a < b ? -1 : a > b ? 1 : left.relativePath < right.relativePath ? -1 : left.relativePath > right.relativePath ? 1 : 0;
  });
  return {
    skills,
    truncated: truncated || skillPaths.size > MAX_SKILLS,
    incomplete,
  };
}
