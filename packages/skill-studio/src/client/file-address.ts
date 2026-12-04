/**
 * `dsh-resource://file/…` address arithmetic for the Studio's right-Sidebar
 * source tab.
 *
 * The address grammar belongs to DSH (see the Workspace Files documentation);
 * this module only builds and reads the Session-scoped form Studio opens. It
 * refuses anything that is not a Session file address instead of inventing a
 * second resource scheme.
 */

/** The scheme and type prefix of a file resource address. */
const FILE_PREFIX = 'dsh-resource://file/';

/** One decoded Session file address. */
export interface SessionFileAddress {
  readonly sessionId: string;
  /** Absolute or workspace-relative `/`-separated path. */
  readonly path: string;
}

/** Component-encode one segment, keeping `:` literal for Windows drive letters. */
function encodeSegment(segment: string): string {
  return encodeURIComponent(segment).replace(/%3A/gi, ':');
}

/**
 * Build the address of one file read through a Session.
 * @param sessionId - the Session whose workspace resolves the path.
 * @param path - absolute or workspace-relative path.
 * @returns the `dsh-resource://file/session/<sessionId>/<path>` address.
 */
export function sessionFileAddress(sessionId: string, path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
  return `${FILE_PREFIX}session/${encodeSegment(sessionId)}/${normalized.split('/').map(encodeSegment).join('/')}`;
}

/**
 * Read a Session file address back into its parts without resolving `.`/`..`.
 * @param address - a candidate resource address.
 * @returns the Session and path, or undefined for any other address.
 */
export function parseSessionFileAddress(address: string): SessionFileAddress | undefined {
  if (!address.startsWith(`${FILE_PREFIX}session/`)) return undefined;
  const rest = address.slice(`${FILE_PREFIX}session/`.length);
  const end = rest.search(/[?#]/);
  const trimmed = end === -1 ? rest : rest.slice(0, end);
  const [encodedSession, ...segments] = trimmed.split('/');
  if (encodedSession === undefined || encodedSession === '' || segments.length === 0) return undefined;
  try {
    return { sessionId: decodeURIComponent(encodedSession), path: segments.map(decodeURIComponent).join('/') };
  } catch {
    return undefined;
  }
}

/**
 * The file name a tab chip and the Studio header show for one address.
 * @param address - a Session file address.
 * @returns the decoded final segment, or the path itself when it has none.
 */
export function fileNameOf(address: string): string {
  const parsed = parseSessionFileAddress(address);
  const path = parsed?.path ?? address;
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (name === '') return path;
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}
