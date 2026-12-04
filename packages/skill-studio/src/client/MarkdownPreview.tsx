/**
 * Safe Markdown rendering for the Preview column.
 *
 * The fixed DSH build does not expose its Markdown component to external
 * bundles. This renderer emits React elements only: no HTML string ever reaches
 * the document, and every link is classified by the shared path resolver.
 */
import * as React from 'react';
import { useMemo } from 'react';
import {
  linkDefinitions,
  parseInline,
  parseMarkdown,
  stripFrontmatter,
  type InlineNode,
  type MarkdownBlock,
} from '../shared/markdown.ts';
import { resolveDocumentLink, type PathRefusal } from '../shared/paths.ts';
import type { Translate } from './dsh-types.ts';

/** Props of the read-only preview body. */
export interface MarkdownPreviewProps {
  readonly text: string;
  readonly currentRelativePath: string;
  readonly t: Translate;
  readonly onNavigate: (relativePath: string) => void;
  readonly onRefused: (refusal: PathRefusal, href: string) => void;
}

/** Render one Markdown file as React elements. */
export function MarkdownPreview(props: MarkdownPreviewProps): React.ReactElement {
  const parsed = useMemo(() => {
    const document = stripFrontmatter(props.text);
    const definitions = linkDefinitions(document.body);
    return { ...document, definitions, blocks: parseMarkdown(document.body) };
  }, [props.text]);

  const name = parsed.frontmatter.name?.trim() ?? '';
  const description = parsed.frontmatter.description?.trim() ?? '';
  const hasCard = parsed.hasFrontmatter && (name.length > 0 || description.length > 0);

  return React.createElement('article', { className: 'dss-markdown' },
    hasCard
      ? React.createElement('aside', { className: 'dss-frontmatter', 'aria-label': props.t('ui.frontmatter') },
        name.length > 0
          ? React.createElement('div', { className: 'dss-frontmatter-row' },
            React.createElement('span', { className: 'dss-frontmatter-key' }, props.t('ui.name')),
            React.createElement('strong', null, name))
          : null,
        description.length > 0
          ? React.createElement('div', { className: 'dss-frontmatter-row' },
            React.createElement('span', { className: 'dss-frontmatter-key' }, props.t('ui.description')),
            React.createElement('span', null, description))
          : null)
      : null,
    parsed.blocks.length === 0
      ? React.createElement('p', { className: 'dss-muted' }, props.t('ui.emptyDirectory'))
      : parsed.blocks.map((block, index) => renderBlock(block, index, parsed.definitions, props)),
    parsed.hasFrontmatter && !hasCard
      ? React.createElement('p', { className: 'dss-muted' }, props.t('ui.frontmatter'))
      : null,
  );
}

function renderBlock(
  block: MarkdownBlock,
  key: number,
  definitions: ReadonlyMap<string, string>,
  props: MarkdownPreviewProps,
): React.ReactElement {
  switch (block.type) {
    case 'heading': {
      const tag = `h${Math.min(6, Math.max(1, block.level))}`;
      return React.createElement(tag, { key, className: `dss-heading dss-heading-${block.level}` },
        inline(block.text, definitions, props));
    }
    case 'paragraph':
      return React.createElement('p', { key }, inline(block.text, definitions, props));
    case 'code':
      return React.createElement('div', { key, className: 'dss-codeblock' },
        React.createElement('div', { className: 'dss-codeblock-lang' }, block.lang.length > 0 ? block.lang : 'text'),
        React.createElement('pre', { className: 'dss-codeblock-pre' },
          React.createElement('code', null, block.code)));
    case 'list': {
      const items = block.items.map((item, index) => React.createElement('li', { key: index },
        inline(item, definitions, props)));
      return block.ordered
        ? React.createElement('ol', { key, start: block.start }, ...items)
        : React.createElement('ul', { key }, ...items);
    }
    case 'blockquote':
      return React.createElement('blockquote', { key }, inline(block.text, definitions, props));
    case 'hr':
      return React.createElement('hr', { key });
    case 'table':
      return React.createElement('div', { key, className: 'dss-table-wrap' },
        React.createElement('table', null,
          React.createElement('thead', null,
            React.createElement('tr', null,
              ...block.header.map((cell, index) => React.createElement('th', { key: index },
                inline(cell, definitions, props))))),
          React.createElement('tbody', null,
            ...block.rows.map((row, rowIndex) => React.createElement('tr', { key: rowIndex },
              ...row.map((cell, cellIndex) => React.createElement('td', { key: cellIndex },
                inline(cell, definitions, props))))))));
  }
}

function inline(
  text: string,
  definitions: ReadonlyMap<string, string>,
  props: MarkdownPreviewProps,
): React.ReactNode[] {
  return renderInline(parseInline(text, definitions), props, 0);
}

function renderInline(
  nodes: readonly InlineNode[],
  props: MarkdownPreviewProps,
  depth: number,
): React.ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${depth}-${index}`;
    switch (node.type) {
      case 'text':
        return node.text;
      case 'code':
        return React.createElement('code', { key, className: 'dss-inline-code' }, node.text);
      case 'strong':
        return React.createElement('strong', { key }, ...renderInline(node.children, props, depth + 1));
      case 'em':
        return React.createElement('em', { key }, ...renderInline(node.children, props, depth + 1));
      case 'strike':
        return React.createElement('s', { key }, ...renderInline(node.children, props, depth + 1));
      case 'image':
        return React.createElement('span', {
          key,
          className: 'dss-image-placeholder',
          title: node.href,
        }, `[${props.t('ui.mediaNotSupported')}: ${node.alt || node.href}]`);
      case 'link': {
        const resolved = resolveDocumentLink(props.currentRelativePath, node.href);
        const children = renderInline(node.children, props, depth + 1);
        if (resolved.kind === 'internal') {
          return React.createElement('a', {
            key,
            href: `#${resolved.suffix}`,
            className: 'dss-link',
            title: resolved.relativePath,
            onClick: (event: React.MouseEvent) => {
              event.preventDefault();
              props.onNavigate(resolved.relativePath);
            },
          }, ...children);
        }
        if (resolved.kind === 'external') {
          return React.createElement('a', {
            key,
            href: resolved.url,
            className: 'dss-link',
            target: '_blank',
            rel: 'noreferrer noopener',
          }, ...children);
        }
        if (resolved.kind === 'refused') {
          return React.createElement('a', {
            key,
            href: '#',
            className: 'dss-link dss-link-refused',
            title: node.href,
            onClick: (event: React.MouseEvent) => {
              event.preventDefault();
              props.onRefused(resolved.refusal, node.href);
            },
          }, ...children);
        }
        return React.createElement('span', { key, className: 'dss-link' }, ...children);
      }
    }
  });
}
