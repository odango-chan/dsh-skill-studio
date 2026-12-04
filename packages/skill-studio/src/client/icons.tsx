/** Inline SVG glyphs for Studio chrome; DSH owns file, folder, and control glyphs. */
import * as React from 'react';

/**
 * The one Studio mark: a source-code sheet. It is drawn with `currentColor`
 * and a single stroke weight so the left-navigation row, the tab chip, and the
 * plugin artwork read as one family at 16, 18, 20, and 24 px.
 */
export function StudioMark(props: { readonly size?: number; readonly className?: string }): React.ReactElement {
  const size = props.size ?? 20;
  return React.createElement('svg', {
    className: ['dss-mark', props.className].filter(Boolean).join(' '),
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': true,
    focusable: 'false',
  },
  React.createElement('g', {
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  },
  React.createElement('path', { d: 'M6.25 3.75h7.5l4 4V20.25H6.25z' }),
  React.createElement('path', { d: 'M13.75 3.75v4h4' }),
  React.createElement('path', { d: 'M10.25 11.5 8 14l2.25 2.5' }),
  React.createElement('path', { d: 'M13.75 11.5 16 14l-2.25 2.5' })));
}

function glyph(paths: readonly string[], size = 16): React.ReactElement {
  return React.createElement('svg', {
    className: 'dss-glyph',
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': true,
    focusable: 'false',
  },
  React.createElement('g', {
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  }, ...paths.map((d, index) => React.createElement('path', { key: index, d }))));
}

/** Reload the Source pane. */
export const RefreshIcon = (): React.ReactElement => glyph([
  'M20 12a8 8 0 1 1-2.34-5.66',
  'M20 4v5h-5',
]);

/** Re-read a failed Source read. */
export const RetryIcon = (): React.ReactElement => glyph([
  'M20 12a8 8 0 1 1-2.34-5.66',
  'M20 4v5h-5',
]);

/** Open the entry panel's action. */
export const OpenIcon = (): React.ReactElement => glyph([
  'M13.5 5.5H6a2 2 0 0 0-2 2V18a2 2 0 0 0 2 2h10.5a2 2 0 0 0 2-2v-7.5',
  'M10 14 20 4M14 4h6v6',
]);
