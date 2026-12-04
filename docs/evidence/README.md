# SKILL Studio · browser acceptance evidence

This directory contains screenshots from the initial native-Dock implementation
of Bundle 0.2.0. Those screenshots are **historical**: they predate the PR #11
remediation and must not be used as evidence for the revised default layout,
single file-tree entry, or explicit fullscreen interaction.

## Fixed environment

- DSH `0.2.2-rc.5`, upstream `9c2670d3bce5275e0d1610272958121af87787bb`
- Isolated DSH Web Profile and keyless onboarding patch
- Sample Workspace: `examples/workspace`
- Playwright 1.56.1 / Chromium, 1280×800 and 900×640

## Current automated checks

The PR's Pages workflow runs `tools/pages/smoke.mjs` against the pinned DSH
Worker preview and verifies:

- the current Bundle opens Source and the official Document Preview;
- opening a Skill does not force fullscreen;
- the Source toolbar's explicit **Expand Studio** action enters native
  fullscreen and the native exit control returns to docked mode.

The Client workflow runs typecheck, unit tests, Bundle build and Client-envelope
inspection. New unit tests cover Preview tab ownership, preservation of ordinary
user text tabs, no fallback to the last text tab, Source request identity /
stale-response ordering, and restoration of the exact Preview occurrence after
a page reload.

The updated `tools/browser/native-evidence.mjs` and
`tools/browser/native-lifecycle.mjs` scripts add the same explicit-fullscreen
check to the isolated native-profile walkthrough. They are manual evidence
scripts; the Pages workflow does not execute them.

## Historical screenshots (pre-remediation)

| File | What it shows |
|---|---|
| `native-01-entry-light.png` | Studio entry panel with Skill cards |
| `native-02-skill-source-preview-light.png` | Source + official Preview in fullscreen native Dock |
| `native-03-file-tree.png` | Initial implementation's file tree inside Source |
| `native-04-yaml.png` | YAML Source and official code Preview |
| `native-05-python.png` | Python Source and official code Preview |
| `native-06-dark.png` | Dark theme |
| `native-07-900x640.png` | Initial 900×640 fullscreen layout |
| `native-08-session-switch.png` | Session switch |
| `native-09-reopened.png` | Reopen behavior before explicit-fullscreen change |
| `native-10-rail.png` | Collapsed rail navigation icon |
| `native-11-plugin-card.png` | Plugin card artwork |

## Pending fresh evidence

After the remediation CI passes, rerun the two scripts against an isolated
native DSH Profile and replace/add screenshots for:

1. Normal DSH shell visible immediately after opening a Skill (no forced
   fullscreen).
2. Source and official Preview in the docked split; only Preview exposes the
   Workspace file-tree toggle.
3. Explicit **Expand Studio** and native exit.
4. Opening an ordinary README before Studio and proving that it remains open
   and unchanged.
5. Preview navigation updates only Studio's Source; closing Preview and
   reopening Studio creates a new owned Preview.
6. Rapid A → B Source navigation where A responds last; only B is displayed.
7. Session switching and reopen behavior.

Until those screenshots are captured, the historical PNGs remain useful for
theme and syntax-highlighting reference only, not as acceptance evidence for the
remediated interaction.
