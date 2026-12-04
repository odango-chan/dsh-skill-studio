/**
 * Minimal frontmatter metadata reader for Skill discovery.
 *
 * This is not a Markdown renderer: Preview goes through DSH's official
 * Document Preview. Studio only needs the leading `name`/`description` scalars
 * to label Skill cards before a file is opened, so this reads the first
 * `---` block and its top-level `key: value` lines. Anything richer is left to
 * the official frontmatter renderer.
 */

/** The Skill metadata fields Studio shows on a card. */
export interface FrontmatterMetadata {
  readonly name?: string;
  readonly description?: string;
}

/** Split one leading YAML frontmatter block from the Markdown body. */
export function splitFrontmatter(text: string): { readonly metadata: FrontmatterMetadata; readonly body: string } {
  const normalized = text.replace(/\r\n/g, '\n');
  if (!normalized.startsWith('---\n')) return { metadata: {}, body: normalized };
  const end = normalized.indexOf('\n---', 3);
  if (end === -1) return { metadata: {}, body: normalized };
  const block = normalized.slice(4, end);
  const body = normalized.slice(end + 4).replace(/^\n+/, '');
  return { metadata: parseScalars(block), body };
}

/** Read the scalar `name`/`description` fields of one frontmatter block. */
function parseScalars(block: string): FrontmatterMetadata {
  const values: { name?: string; description?: string } = {};
  for (const line of block.split('\n')) {
    const match = /^(name|description):[ \t]*(.*)$/.exec(line);
    if (match === null) continue;
    const key = match[1] as 'name' | 'description';
    const raw = match[2] ?? '';
    const value = unquote(raw.trim());
    if (value !== '') values[key] = value;
  }
  return values;
}

function unquote(value: string): string {
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) return value.slice(1, -1);
  }
  return value;
}

/** One-line summary for a Skill card. */
export function summarize(text: string, max: number): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= max) return collapsed;
  return `${collapsed.slice(0, Math.max(0, max - 1))}…`;
}
