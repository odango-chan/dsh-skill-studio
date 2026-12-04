/**
 * CodeMirror 6 source view for the Studio's Source tab.
 *
 * The editor is read-only: this release does not save. Colors come only from
 * DSH theme tokens (plus Studio's own light/dark syntax variables), so the
 * native light and dark themes restyle the editor without a remount.
 */
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, lineNumbers } from '@codemirror/view';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { yaml, yamlFrontmatter } from '@codemirror/lang-yaml';
import { python } from '@codemirror/lang-python';
import { tags } from '@lezer/highlight';

/** Syntax colors per theme; the rest of the chrome reads DSH theme tokens. */
const HIGHLIGHT = HighlightStyle.define([
  { tag: tags.heading, color: 'var(--dss-tok-heading)', fontWeight: '600' },
  { tag: tags.strong, fontWeight: '600' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: [tags.keyword, tags.operatorKeyword], color: 'var(--dss-tok-keyword)' },
  { tag: [tags.atom, tags.bool, tags.number], color: 'var(--dss-tok-number)' },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: 'var(--dss-tok-string)' },
  { tag: [tags.comment, tags.lineComment, tags.blockComment], color: 'var(--dss-tok-comment)', fontStyle: 'italic' },
  { tag: [tags.propertyName, tags.definition(tags.propertyName), tags.attributeName], color: 'var(--dss-tok-property)' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.labelName], color: 'var(--dss-tok-function)' },
  { tag: [tags.typeName, tags.className, tags.namespace], color: 'var(--dss-tok-type)' },
  { tag: [tags.link, tags.url], color: 'var(--dss-tok-link)' },
  { tag: tags.meta, color: 'var(--dss-tok-meta)' },
  { tag: tags.quote, color: 'var(--dss-tok-comment)' },
  { tag: tags.invalid, color: 'var(--dsw-alias-state-error-primary, #B3261E)' },
]);

/** Editor chrome; every color is a token so light/dark changes need no remount. */
const THEME = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'transparent',
    color: 'var(--dsw-alias-label-primary, currentColor)',
    fontSize: 'var(--dsh-code-font-size, 12px)',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily: 'var(--dsh-font-family-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)',
    lineHeight: '1.65',
    overflow: 'auto',
  },
  '.cm-content': { padding: '10px 0 20px', caretColor: 'transparent' },
  '.cm-line': { padding: '0 14px' },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    color: 'var(--dsw-alias-label-secondary, currentColor)',
    border: 'none',
    paddingInlineStart: '8px',
    opacity: '0.75',
  },
  '.cm-lineNumbers .cm-gutterElement': { minWidth: '30px', padding: '0 6px 0 2px' },
  '.cm-activeLine': { backgroundColor: 'transparent' },
  '.cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'color-mix(in srgb, var(--dsw-alias-state-idle-primary, #4D6BFE) 24%, transparent)',
  },
});

/** The language extension the file's name selects. */
function languageFor(path: string): Extension {
  const normalized = path.toLowerCase();
  const name = normalized.slice(normalized.lastIndexOf('/') + 1);
  const extension = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : '';
  if (extension === 'md' || extension === 'markdown' || extension === 'mdx') {
    return yamlFrontmatter({ content: markdownLanguage });
  }
  if (extension === 'yaml' || extension === 'yml') return yaml();
  if (extension === 'py' || extension === 'pyi') return python();
  return [];
}

function createState(doc: string, path: string): EditorState {
  return EditorState.create({
    doc,
    extensions: [
      lineNumbers(),
      EditorState.readOnly.of(true),
      EditorView.editable.of(false),
      EditorView.lineWrapping,
      EditorState.tabSize.of(2),
      THEME,
      syntaxHighlighting(HIGHLIGHT),
      languageFor(path),
    ],
  });
}

/** A mounted source editor; the tab body owns its lifetime. */
export interface SourceEditor {
  setDocument(text: string, path: string): void;
  focus(): void;
  destroy(): void;
}

/**
 * Mount a read-only editor into one host element.
 * @param host - the scrollport element the editor fills.
 * @returns the editor operations the tab body calls.
 */
export function createSourceEditor(host: HTMLElement): SourceEditor {
  let view = new EditorView({ parent: host, state: createState('', '') });
  return {
    setDocument(text: string, path: string): void {
      view.setState(createState(text, path));
    },
    focus(): void {
      view.focus();
    },
    destroy(): void {
      view.destroy();
      view = undefined as unknown as EditorView;
    },
  };
}
