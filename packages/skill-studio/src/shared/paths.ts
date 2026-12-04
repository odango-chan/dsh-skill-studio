/**
 * Workspace path arithmetic shared by the Client and its tests.
 *
 * The Host exposes Workspace Files as absolute paths. Studio keeps a
 * workspace-relative path as the user-facing identity and converts only at the
 * Remote boundary. Every conversion here refuses a path that can climb out of
 * the Session root.
 */

/** Why a Workspace-relative path or reference was refused. */
export type PathRefusal = 'absolute' | 'traversal' | 'invalid' | 'outside' | 'unsafe-protocol';

/** A refusal that carries a machine-readable reason for the UI. */
export class WorkspacePathError extends Error {
  readonly refusal: PathRefusal;

  constructor(refusal: PathRefusal, message: string) {
    super(message);
    this.name = 'WorkspacePathError';
    this.refusal = refusal;
  }
}

const CONTROL = /[\u0000-\u001F\u007F]/;
const DRIVE = /^[a-zA-Z]:\//;
const UNC = /^\/\//;
const SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

/** Normalize a native or remote root to forward slashes without trailing separators. */
export function normalizeWorkspaceRoot(root: string): string {
  if (typeof root !== 'string' || root.length === 0) return '';
  let normalized = root.replace(/\\/g, '/');
  normalized = normalized.replace(/\/{2,}/g, (match, offset: number) =>
    offset === 0 && UNC.test(normalized) ? '//' : '/');
  while (normalized.length > 1 && normalized.endsWith('/') && !/^[a-zA-Z]:\/$/.test(normalized)) {
    normalized = normalized.slice(0, -1);
  }
  return normalized;
}

/** True when the root is a Windows drive or UNC path, where containment ignores case. */
function isCaseInsensitiveRoot(root: string): boolean {
  return DRIVE.test(root) || root.startsWith('//');
}

/**
 * Validate a workspace-relative path. The returned value is the canonical
 * spelling: forward slashes, no empty or dot segments.
 */
export function normalizeRelativePath(path: string): string {
  if (typeof path !== 'string' || path.length === 0) {
    throw new WorkspacePathError('invalid', 'A Workspace-relative path must not be empty');
  }
  if (path.length > 4096) {
    throw new WorkspacePathError('invalid', 'The Workspace-relative path is too long');
  }
  if (CONTROL.test(path)) {
    throw new WorkspacePathError('invalid', 'A Workspace-relative path must not contain control characters');
  }
  if (path.includes('\\')) {
    throw new WorkspacePathError('invalid', 'A Workspace-relative path must use "/" separators');
  }
  if (path.startsWith('/') || DRIVE.test(path) || UNC.test(path) || path === '~' || path.startsWith('~/')) {
    throw new WorkspacePathError('absolute', 'A Workspace-relative path must not be absolute');
  }
  const segments = path.split('/');
  for (const segment of segments) {
    if (segment.length === 0) {
      throw new WorkspacePathError('invalid', 'A Workspace-relative path must not contain empty segments');
    }
    if (segment === '.' || segment === '..') {
      throw new WorkspacePathError('traversal', 'A Workspace-relative path must not contain "." or ".."');
    }
  }
  return segments.join('/');
}

/** Convert a canonical relative path into the absolute path the Remote accepts. */
export function toWorkspaceAbsolutePath(root: string, relativePath: string): string {
  const normalizedRoot = normalizeWorkspaceRoot(root);
  const relative = normalizeRelativePath(relativePath);
  if (normalizedRoot === '' || normalizedRoot === '/') return '/' + relative;
  if (normalizedRoot.endsWith('/')) return normalizedRoot + relative;
  return normalizedRoot + '/' + relative;
}

/**
 * Convert an absolute path reported by the Remote back into a root-relative
 * path, or return null when it is not inside this root.
 */
export function relativeFromWorkspaceAbsolute(root: string, absolutePath: string): string | null {
  const normalizedRoot = normalizeWorkspaceRoot(root);
  if (normalizedRoot === '') return null;
  let candidate = typeof absolutePath === 'string' ? absolutePath.replace(/\\/g, '/') : '';
  if (candidate.length === 0) return null;
  candidate = candidate.replace(/\/{2,}/g, '/');
  const caseInsensitive = isCaseInsensitiveRoot(normalizedRoot);
  const compareRoot = caseInsensitive ? normalizedRoot.toLowerCase() : normalizedRoot;
  let compareCandidate = caseInsensitive ? candidate.toLowerCase() : candidate;
  while (compareCandidate.length > 1 && compareCandidate.endsWith('/')) {
    compareCandidate = compareCandidate.slice(0, -1);
    candidate = candidate.slice(0, -1);
  }
  if (compareCandidate === compareRoot) return '';
  const prefix = compareRoot === '/' ? '/' : compareRoot + '/';
  if (!compareCandidate.startsWith(prefix)) return null;
  return candidate.slice(prefix.length);
}

/** The workspace-relative directory that contains a file, or '' at the root. */
export function relativeDirectoryOf(relativePath: string): string {
  const index = relativePath.lastIndexOf('/');
  return index < 0 ? '' : relativePath.slice(0, index);
}

/** The final segment of a relative or absolute path. */
export function basename(path: string): string {
  const normalized = path.replace(/\\/g, '/');
  const index = normalized.lastIndexOf('/');
  return index < 0 ? normalized : normalized.slice(index + 1);
}

/** A Markdown link resolved inside the Workspace, outside it, or refused. */
export type ResolvedLink =
  | { readonly kind: 'internal'; readonly relativePath: string; readonly suffix: string }
  | { readonly kind: 'same-document' }
  | { readonly kind: 'external'; readonly url: string }
  | { readonly kind: 'refused'; readonly refusal: PathRefusal; readonly href: string };

/**
 * Resolve an authored Markdown href against the directory of the current file.
 * Only `http:`/`https:`/`mailto:` targets leave DSH; every other scheme is
 * refused. Percent escapes are decoded before containment checks.
 */
export function resolveDocumentLink(currentRelativePath: string, rawHref: string): ResolvedLink {
  const href = rawHref.trim();
  if (href.length === 0) return { kind: 'same-document' };
  if (href.startsWith('#')) return { kind: 'same-document' };
  if (SCHEME.test(href)) {
    const scheme = href.slice(0, href.indexOf(':')).toLowerCase();
    if (scheme === 'http' || scheme === 'https' || scheme === 'mailto') {
      return { kind: 'external', url: href };
    }
    return { kind: 'refused', refusal: 'unsafe-protocol', href };
  }
  if (href.startsWith('//')) {
    return { kind: 'refused', refusal: 'unsafe-protocol', href };
  }

  let decoded: string;
  try {
    decoded = decodeURIComponent(href);
  } catch {
    return { kind: 'refused', refusal: 'invalid', href };
  }
  if (CONTROL.test(decoded) || decoded.includes('\\')) {
    return { kind: 'refused', refusal: 'invalid', href };
  }

  let pathPart = decoded;
  const hashIndex = pathPart.indexOf('#');
  const suffix = hashIndex >= 0 ? pathPart.slice(hashIndex) : '';
  if (hashIndex >= 0) pathPart = pathPart.slice(0, hashIndex);
  const queryIndex = pathPart.indexOf('?');
  if (queryIndex >= 0) pathPart = pathPart.slice(0, queryIndex);
  if (pathPart.length === 0) return { kind: 'same-document' };

  const current = normalizeRelativePath(currentRelativePath);
  const segments = pathPart.startsWith('/')
    ? []
    : relativeDirectoryOf(current).split('/').filter((segment) => segment.length > 0);

  for (const segment of pathPart.replace(/^\/+/, '').split('/')) {
    if (segment.length === 0 || segment === '.') continue;
    if (segment === '..') {
      if (segments.length === 0) {
        return { kind: 'refused', refusal: 'outside', href };
      }
      segments.pop();
      continue;
    }
    segments.push(segment);
  }
  if (segments.length === 0) return { kind: 'same-document' };
  try {
    return { kind: 'internal', relativePath: segments.join('/'), suffix };
  } catch {
    return { kind: 'refused', refusal: 'invalid', href };
  }
}

/** The preview treatment chosen from a file name. */
export type PreviewKind = 'markdown' | 'json' | 'python' | 'text' | 'unsupported';

/** Classify a file for Source/Preview rendering. */
export function previewKindOf(relativePath: string): PreviewKind {
  const name = basename(relativePath).toLowerCase();
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '';
  if (name === 'skill.md' || extension === 'md' || extension === 'markdown' || extension === 'mdx') {
    return 'markdown';
  }
  if (extension === 'json') return 'json';
  if (extension === 'py') return 'python';
  if (
    extension === 'txt' || extension === 'yaml' || extension === 'yml' || extension === 'toml'
    || extension === 'ts' || extension === 'tsx' || extension === 'js' || extension === 'jsx'
    || extension === 'css' || extension === 'html' || extension === 'xml' || extension === 'svg'
    || extension === 'sh' || extension === 'ps1' || extension === 'ini' || extension === 'cfg'
    || extension === 'csv' || extension === 'rs' || extension === 'go' || extension === 'java'
    || extension === 'c' || extension === 'h' || extension === 'cpp' || extension === 'hpp'
    || extension === 'lua' || extension === 'rb' || extension === 'php' || extension === 'kt'
    || extension === 'swift' || extension === 'sql' || extension === 'dockerfile' || name === 'dockerfile'
  ) {
    return 'text';
  }
  return 'unsupported';
}

/** Whether a file name is a Skill entry point. */
export function isSkillEntryPath(relativePath: string): boolean {
  return basename(relativePath).toLowerCase() === 'skill.md';
}

/** Pick a display label for a refused reference. */
export function refusalKey(refusal: PathRefusal): 'ui.linkOutside' | 'ui.linkInvalid' | 'ui.linkBlocked' {
  switch (refusal) {
    case 'outside':
      return 'ui.linkOutside';
    case 'unsafe-protocol':
      return 'ui.linkBlocked';
    default:
      return 'ui.linkInvalid';
  }
}
