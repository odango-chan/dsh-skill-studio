/**
 * A deliberately small, dependency-free Markdown reader.
 *
 * The fixed DSH build exposes no public Markdown renderer to external bundles,
 * so Studio owns this parser. It renders React elements only: raw HTML is
 * always text, and link destinations are classified by `resolveDocumentLink`
 * before anything becomes an anchor. Supported syntax is documented in
 * docs/DETAIL.md and covered by tests.
 */

/** One rendered block. No block carries raw HTML. */
export type MarkdownBlock =
  | { readonly type: 'heading'; readonly level: number; readonly text: string }
  | { readonly type: 'paragraph'; readonly text: string }
  | { readonly type: 'code'; readonly lang: string; readonly code: string }
  | { readonly type: 'list'; readonly ordered: boolean; readonly start: number; readonly items: readonly string[] }
  | { readonly type: 'blockquote'; readonly text: string }
  | { readonly type: 'hr' }
  | { readonly type: 'table'; readonly header: readonly string[]; readonly rows: readonly (readonly string[])[] };

/** One inline run. Text is always rendered as a text node, never as HTML. */
export type InlineNode =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'code'; readonly text: string }
  | { readonly type: 'strong'; readonly children: readonly InlineNode[] }
  | { readonly type: 'em'; readonly children: readonly InlineNode[] }
  | { readonly type: 'strike'; readonly children: readonly InlineNode[] }
  | { readonly type: 'link'; readonly href: string; readonly children: readonly InlineNode[] }
  | { readonly type: 'image'; readonly href: string; readonly alt: string };

/** Frontmatter plus the body a preview should render. */
export interface MarkdownDocument {
  readonly hasFrontmatter: boolean;
  readonly frontmatter: Readonly<Record<string, string>>;
  readonly body: string;
}

const FENCE = /^\s*(`{3,}|~{3,})\s*([^\s`]*)\s*$/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const HR = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const UL = /^\s*[-*+]\s+(.*)$/;
const OL = /^\s*(\d{1,9})[.)]\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const DEFINITION = /^\s*\[([^\]]+)\]:\s*(\S+)(?:\s+"[^"]*")?\s*$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)+\|?\s*$/;

/** Split leading YAML frontmatter from a Markdown file without a YAML dependency. */
export function stripFrontmatter(text: string): MarkdownDocument {
  const normalized = text.replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  if (lines[0]?.trim() !== '---') {
    return { hasFrontmatter: false, frontmatter: {}, body: normalized };
  }
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  if (end < 0) {
    return { hasFrontmatter: false, frontmatter: {}, body: normalized };
  }
  const frontmatter = parseFrontmatter(lines.slice(1, end));
  return {
    hasFrontmatter: true,
    frontmatter,
    body: lines.slice(end + 1).join('\n'),
  };
}

function parseScalar(raw: string): string {
  const value = raw.trim();
  if (value.length === 0) return '';
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    try {
      return JSON.parse(value) as string;
    } catch {
      return value.slice(1, -1);
    }
  }
  if (value.startsWith("'") && value.endsWith("'") && value.length >= 2) {
    return value.slice(1, -1).replace(/''/g, "'");
  }
  return value.replace(/\s+#.*$/, '').trim();
}

/** Parse flat YAML keys used by Skill frontmatter; nested YAML is kept as text. */
export function parseFrontmatter(lines: readonly string[]): Record<string, string> {
  const fields: Record<string, string> = {};
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    if (line.trim().length === 0 || line.trimStart().startsWith('#')) continue;
    if (/^\s/.test(line)) continue;
    const colon = line.indexOf(':');
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim();
    const raw = line.slice(colon + 1).trim();
    if (raw === '|' || raw === '>' || /^[|>][+-]?$/.test(raw)) {
      const body: string[] = [];
      for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
        const next = lines[cursor] ?? '';
        if (next.length > 0 && !/^\s/.test(next)) break;
        body.push(next);
        index = cursor;
      }
      const nonEmpty = body.filter((entry) => entry.trim().length > 0);
      const indent = nonEmpty.length > 0
        ? Math.min(...nonEmpty.map((entry) => (entry.match(/^\s*/)?.[0] ?? '').length))
        : 0;
      const trimmed = body.map((entry) => entry.slice(Math.min(indent, entry.length)));
      fields[key] = raw.startsWith('>')
        ? trimmed.join(' ').replace(/\s+/g, ' ').trim()
        : trimmed.join('\n').trim();
      continue;
    }
    fields[key] = parseScalar(raw);
  }
  return fields;
}

/** Parse the block structure of a Markdown body. */
export function parseMarkdown(body: string): MarkdownBlock[] {
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index] ?? '';
    if (line.trim().length === 0) {
      index += 1;
      continue;
    }
    if (DEFINITION.test(line)) {
      index += 1;
      continue;
    }

    const fence = FENCE.exec(line);
    if (fence) {
      const marker = fence[1] ?? '```';
      const lang = (fence[2] ?? '').trim();
      const code: string[] = [];
      index += 1;
      while (index < lines.length) {
        const candidate = lines[index] ?? '';
        if (candidate.trim().startsWith(marker)) {
          index += 1;
          break;
        }
        code.push(candidate);
        index += 1;
      }
      blocks.push({ type: 'code', lang, code: code.join('\n') });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading?.[1] !== undefined) {
      blocks.push({
        type: 'heading',
        level: heading[1].length,
        text: heading[2] ?? '',
      });
      index += 1;
      continue;
    }

    if (HR.test(line)) {
      blocks.push({ type: 'hr' });
      index += 1;
      continue;
    }

    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (index < lines.length) {
        const match = QUOTE.exec(lines[index] ?? '');
        if (!match) break;
        quoted.push(match[1] ?? '');
        index += 1;
      }
      blocks.push({ type: 'blockquote', text: quoted.join('\n') });
      continue;
    }

    const unordered = UL.exec(line);
    const ordered = OL.exec(line);
    if (unordered || ordered) {
      const isOrdered = ordered !== null && unordered === null;
      const start = isOrdered ? Number(ordered?.[1] ?? '1') : 1;
      const items: string[] = [];
      while (index < lines.length) {
        const current = lines[index] ?? '';
        const item = isOrdered ? OL.exec(current) : UL.exec(current);
        if (!item) break;
        items.push(isOrdered ? (item[2] ?? '') : (item[1] ?? ''));
        index += 1;
        while (index < lines.length) {
          const continuation = lines[index] ?? '';
          if (continuation.trim().length === 0) break;
          if (UL.test(continuation) || OL.test(continuation)) break;
          if (!/^\s+/.test(continuation) && !QUOTE.test(continuation)) break;
          items[items.length - 1] = (items[items.length - 1] ?? '') + ' ' + continuation.trim();
          index += 1;
        }
      }
      blocks.push({ type: 'list', ordered: isOrdered, start, items });
      continue;
    }

    if (line.includes('|') && index + 1 < lines.length && TABLE_SEPARATOR.test(lines[index + 1] ?? '')) {
      const header = splitTableRow(line);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && (lines[index] ?? '').includes('|')) {
        rows.push(splitTableRow(lines[index] ?? ''));
        index += 1;
      }
      blocks.push({ type: 'table', header, rows });
      continue;
    }

    const paragraph: string[] = [];
    while (index < lines.length) {
      const current = lines[index] ?? '';
      if (current.trim().length === 0) break;
      if (paragraph.length > 0 && (
        FENCE.test(current) || HEADING.test(current) || HR.test(current) || QUOTE.test(current)
        || UL.test(current) || OL.test(current) || DEFINITION.test(current)
      )) break;
      paragraph.push(current.trim());
      index += 1;
    }
    blocks.push({ type: 'paragraph', text: paragraph.join(' ') });
  }
  return blocks;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

interface InlineRule {
  readonly pattern: RegExp;
  readonly build: (match: RegExpExecArray) => InlineNode | null;
}

/**
 * Parse inline runs. The order is deliberate: code first, then links, then
 * emphasis, then plain text. Reference definitions are resolved by the caller.
 */
export function parseInline(
  text: string,
  definitions: ReadonlyMap<string, string> = new Map(),
  depth = 0,
): InlineNode[] {
  if (depth > 8 || text.length === 0) return text.length > 0 ? [{ type: 'text', text }] : [];

  const rules: InlineRule[] = [
    {
      pattern: /^`([^`]+)`/,
      build: (match) => ({ type: 'code', text: match[1] ?? '' }),
    },
    {
      pattern: /^!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/,
      build: (match) => ({ type: 'image', alt: match[1] ?? '', href: match[2] ?? '' }),
    },
    {
      pattern: /^\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/,
      build: (match) => ({
        type: 'link',
        href: match[2] ?? '',
        children: parseInline(match[1] ?? '', definitions, depth + 1),
      }),
    },
    {
      pattern: /^\[([^\]]+)\]\[([^\]]*)\]/,
      build: (match) => {
        const id = (match[2] || match[1] || '').trim().toLowerCase();
        const href = definitions.get(id);
        if (href === undefined) return { type: 'text', text: match[0] ?? '' };
        return {
          type: 'link',
          href,
          children: parseInline(match[1] ?? '', definitions, depth + 1),
        };
      },
    },
    {
      pattern: /^\*\*([^*]+)\*\*/,
      build: (match) => ({ type: 'strong', children: parseInline(match[1] ?? '', definitions, depth + 1) }),
    },
    {
      pattern: /^__([^_]+)__/,
      build: (match) => ({ type: 'strong', children: parseInline(match[1] ?? '', definitions, depth + 1) }),
    },
    {
      pattern: /^~~([^~]+)~~/,
      build: (match) => ({ type: 'strike', children: parseInline(match[1] ?? '', definitions, depth + 1) }),
    },
    {
      pattern: /^\*([^*]+)\*/,
      build: (match) => ({ type: 'em', children: parseInline(match[1] ?? '', definitions, depth + 1) }),
    },
    {
      pattern: /^_([^_]+)_/,
      build: (match) => ({ type: 'em', children: parseInline(match[1] ?? '', definitions, depth + 1) }),
    },
    {
      pattern: /^<((?:https?:\/\/|mailto:)[^>\s]+)>/,
      build: (match) => ({
        type: 'link',
        href: match[1] ?? '',
        children: [{ type: 'text', text: match[1] ?? '' }],
      }),
    },
  ];

  const nodes: InlineNode[] = [];
  let rest = text;
  while (rest.length > 0) {
    let matched = false;
    for (const rule of rules) {
      const match = rule.pattern.exec(rest);
      if (!match) continue;
      const built = rule.build(match);
      if (built) nodes.push(built);
      rest = rest.slice(match[0].length);
      matched = true;
      break;
    }
    if (matched) continue;
    const next = findNextInlineStart(rest, 1);
    const slice = next <= 1 ? rest.slice(0, 1) : rest.slice(0, next);
    nodes.push({ type: 'text', text: slice });
    rest = rest.slice(slice.length);
  }
  return nodes;
}

function findNextInlineStart(text: string, from: number): number {
  for (let index = from; index < text.length; index += 1) {
    const ch = text[index];
    if (ch === '`' || ch === '[' || ch === '*' || ch === '_' || ch === '~' || ch === '<' || ch === '!') {
      return index;
    }
  }
  return text.length;
}

/** Collect the plain text of inline nodes, e.g. for anchors or outlines. */
export function inlineText(nodes: readonly InlineNode[]): string {
  return nodes.map((node) => {
    switch (node.type) {
      case 'text':
      case 'code':
        return node.text;
      case 'strong':
      case 'em':
      case 'strike':
      case 'link':
        return inlineText(node.children);
      case 'image':
        return node.alt;
    }
  }).join('');
}

/** Collect the reference-style link definitions of a Markdown body. */
export function linkDefinitions(body: string): Map<string, string> {
  const definitions = new Map<string, string>();
  for (const line of body.split('\n')) {
    const match = DEFINITION.exec(line);
    if (match?.[1] !== undefined && match[2] !== undefined) {
      definitions.set(match[1].trim().toLowerCase(), match[2]);
    }
  }
  return definitions;
}

/** Extract every link target authored in a Markdown body (outside fenced code). */
export function extractLinkTargets(body: string): string[] {
  const definitions = linkDefinitions(body);
  const targets: string[] = [];
  for (const block of parseMarkdown(body)) {
    const text = block.type === 'paragraph' || block.type === 'heading' || block.type === 'blockquote'
      ? block.text
      : block.type === 'list'
        ? block.items.join('\n')
        : '';
    for (const node of parseInline(text, definitions)) collectLinks(node, targets);
  }
  return targets;
}

function collectLinks(node: InlineNode, output: string[]): void {
  if (node.type === 'link') output.push(node.href);
  if (node.type === 'strong' || node.type === 'em' || node.type === 'strike' || node.type === 'link') {
    for (const child of node.children) collectLinks(child, output);
  }
}

/** A one-line, whitespace-collapsed summary used by list previews. */
export function summarize(text: string, limit = 140): string {
  const collapsed = text.replace(/\s+/g, ' ').trim();
  return collapsed.length <= limit ? collapsed : collapsed.slice(0, limit - 1) + '…';
}
