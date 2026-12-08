# Windows GUI acceptance evidence 鈥?SKILL Studio for VS Code 0.4.0

Captured 2026-12-08 on Windows 11 x64, VS Code Desktop `1.149.0`, DSH `0.2.2-rc.5`, extension
`odango-chan.skill-studio 0.4.0` installed from `skill-studio-0.4.0.vsix` into an isolated
`--user-data-dir` / `--extensions-dir`.

The driver is [`vscode-extension/test/gui/acceptance.cjs`](../../../vscode-extension/test/gui/acceptance.cjs).
It drives a real window through the Command Palette, settings files and a real sash drag, and asserts
against the live DSH document (`window.__skillStudioThemeBridge.state`, computed CSS custom properties,
`performance.timeOrigin`) and the extension's own output channel 鈥?not against mocks.

| File | What it shows |
|---|---|
| `01-workbench-light.png` | SKILL Studio Light painted by the workbench |
| `02-chat-light.png` | real DSH Chat in the right Secondary Side Bar |
| `03-chat-light-bridge.png` | the same, with the companion active |
| `04-chat-dark.png` | live switch to SKILL Studio Dark (no DSH reload) |
| `05-font-size-20.png` | `editor.fontSize` 20 鈫?DSH code font 16 px live, UI text unchanged |
| `06-high-contrast.png` | High Contrast: black canvas, white text, contrast border |
| `07-narrow-300/400/600.png` | real reflow of the DSH frame at three widths |
| `08-real-agent-reply.png` | a real agent turn completed in the side bar |
| `09-session-restored.png` | Chat closed and reopened on the same session |
| `10-external-dsh-parallel.png` | a user-started `dsh web` left running beside the managed instance |
| `11-restarted.png` | a killed instance replaced by a new owned instance |
| `12-two-windows.png` | the second VS Code window with its own instance |
| `13-after-reload.png` | the Chat restored after an extension-host reload |
| `14-final-three-pane.png` | Explorer + editor + DSH Chat side by side |
| `15-stop-and-restart.png` | `Stop` on a restored instance, then a fresh instance on reopen |
| `15-final-smoke-light.png` | the committed VSIX re-checked: official bridge active in light theme |
| `smoke-final.json` | final-build smoke: strategy, applied tokens, revision, tokens, typography |
| `bridge-light.json` | live bridge state: strategy `official-override-tokens`, 45 tokens, 0 dropped, revision |
| `state-dark.json` | dark tokens + typography from the live document |
| `state-high-contrast.json` | high-contrast tokens from the live document |
| `font-size.json` | before/after typography for the live font-size change |
| `narrow.json` | requested width vs real frame width, overflow and composer per width |
| `conversation.txt` | transcript tail + the assistant message node of the real agent turn |
| `adapter-boundary.json` | adapter refusals for unauthenticated/cross-origin/non-entry requests |
| `external-dsh.json` | port of the user-started host that was correctly not adopted |
| `windows.json` | the two workbench page titles used to identify the windows |
| `results.json` | full check list (37/37), first-run failures, re-run records, pixel summary |
| `pixels.json` | full-image histograms proving the PNGs are real rendered screenshots |

Pixel verification (Pillow, full image): light screenshot 89.8 % `#ffffff` with 2 793 unique colours, dark
65 % `#15171b` with 2 940, high contrast 95.0 % `#000000` with 1 867, agent reply 3 185 unique colours.

Notes on `results.json`: the first full run recorded 37 checks, 35 of which passed. The two failures were in
the *driver* (a shell-wrapped `code --new-window` opened one window; the final-layout step asserted before
revealing the Chat). Both steps were fixed and re-run; the re-run results are listed under `reruns`, and the
first-run failures stay visible for auditability.

