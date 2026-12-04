/** Inline SVG glyphs for Studio chrome; DSH owns file/folder glyphs in the tree. */
import * as React from 'react';

/** A compact, host-aligned file/code mark (same geometry as icon.svg). */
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
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  },
  React.createElement('path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }),
  React.createElement('path', { d: 'M14 2v6h6M10 13l-2 2 2 2M14 13l2 2-2 2' })));
}

function icon(paths: readonly string[], size = 16): React.ReactElement {
  return React.createElement('svg', {
    className: 'dss-icon',
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': true,
    focusable: 'false',
  },
  React.createElement('g', {
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
  }, ...paths.map((d, index) => React.createElement('path', { key: index, d }))));
}

/** Workspace-files popover trigger. */
export const FolderIcon = (): React.ReactElement => icon([
  'M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z',
]);

/** Return to the previous document. */
export const BackIcon = (): React.ReactElement => icon([
  'M14.5 5 7.5 12l7 7',
]);

/** Dismiss the file popover or a notice. */
export const CloseIcon = (): React.ReactElement => icon([
  'M6 6l12 12M18 6 6 18',
]);

/** Retry a failed read. */
export const RetryIcon = (): React.ReactElement => icon([
  'M20 12a8 8 0 1 1-2.34-5.66',
  'M20 4v5h-5',
]);
