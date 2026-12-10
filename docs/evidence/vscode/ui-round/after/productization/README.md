> **Historical record (2026-12-08, commit b2af9e8). SUPERSEDED for the restart-recovery finding.**
> The reloadHost / upgrade-path failures recorded below were fixed later by the PR #18
> lifecycle hardening (service identity + restore-before-cleanup) and re-verified on the
> final packaged build; see docs/evidence/vscode-lifecycle/README.md and
> docs/evidence/integration/README.md. This file is kept unchanged as history.

# SKILL Studio 0.4.0 — productization evidence (install / upgrade / uninstall / failure recovery)

Real-GUI verification on Windows 11 with a real VS Code Desktop 1.149.0, a real
DSH 0.2.2-rc.5 launcher, and isolated VS Code profiles. Nothing here is mocked.

- VSIX under test: `C:\Users\z00587616\Documents\ConnectionAgent\dsh-skill-studio\.agents\tmp\ui-round-after.vsix`
- Build: commit **b2af9e8** (`fix(vscode): tolerate slow extension-host reloads in the instance reaper`), 82,464 bytes, 31 files,
  SHA-256 `d934f03d5cd236ba24ffbc634e77e0889b47eb4552a0b6ed9eb861cba16f097b`.
  (An earlier run in this session used the superseded a3fc876 artifact; the final
  numbers below are all from the b2af9e8 VSIX.)
- Productization scratch (not part of the repo): `C:\Users\z00587616\Documents\ConnectionAgent\dsh-skill-studio\.agents\tmp\ui-round-productization`
- Isolated profiles: `...\ui-round-productization\profiles\p1` and `...\profiles\p2`
  (`--extensions-dir <profile>\extensions --user-data-dir <profile>\user-data`)
- CDP port used: **9436** (the sibling agent's 9435 window and the user's DeepSeek
  Harness Desktop were never touched).

## Commands actually run

```
# install / update (real CLI, isolated profile)
code.cmd --install-extension <ui-round-after.vsix> --force \
  --extensions-dir <p1>\extensions --user-data-dir <p1>\user-data

# launch the real VS Code on a copy of examples/workspace
Code.exe --user-data-dir=<p1>\user-data --extensions-dir=<p1>\extensions \
  --remote-debugging-port=9436 --new-window --skip-welcome \
  --disable-workspace-trust <workspace copy>

# drive the real GUI over CDP (helpers copied from vscode-extension/test/gui/cdp.cjs)
#   Command Palette: "SKILL Studio: Open DSH Chat"
#   Update rehearsal: same VSIX --force, then "Developer: Restart Extension Host"
#   Close: taskkill /PID <own VS Code pid>  (WM_CLOSE = title-bar close; runs dispose/reaper)

# uninstall (real CLI)
code.cmd --uninstall-extension odango-chan.skill-studio \
  --extensions-dir <p1>\extensions --user-data-dir <p1>\user-data
```

## Results

| Check | Result | Key facts |
| --- | --- | --- |
| A. VSIX integrity | **PASS** (15/15) | 0.4.0, 31 files, one extension surface, `dist/node` + `dist/web` entries, 2 colour themes + icon theme + `themes/skill-studio-markdown-preview.css`, `dsh-companion/{index.js,client.js,package.json,cordis.patch.yml}`, `resources/reap-instance.ps1`; retired `chat/`/`theme/` trees absent; no `serverUrl`/`hostMode`/`autoStart` settings; no `view/title` menu; `dshChat.autoStartCommand` scope `machine`; `markdown.previewStyles` contributed. See `vsix.json`, `vsix-files.txt`. |
| B. Fresh install | **PASS** (9/9) | One extension dir `odango-chan.skill-studio-0.4.0`; instance **3bafb08661d18186af2bcd97**, pid **17928**, upstream `127.0.0.1:50199`, `ownsHost: true`; isolated DSH_HOME `<p1>\user-data\User\globalStorage\odango-chan.skill-studio\dsh-instances\<id>\home`; companion **0.4.0** == extension **0.4.0**; theme bridge `official-override-tokens`, applied **45**, dropped 0; no `dshChat.message.unknown` for `skill-studio/theme-state`. See `install.json`, `screenshot-install.png`. |
| C. Upgrade path (same-version update rehearsal) | **FAIL** | Real exthost restart happened (`Developer: Restart Extension Host`, exthost 24168 → 37416) and the extension stayed 0.4.0, but the same instance was **not** adopted: `dshChat.instance.restore.failed reason=process-gone` for 3bafb0…, then `dshHost.spawn` + new instance **48d2b51aeed7b2878d02d2cf**: `spawnsAfterRestart: 1`, `sameInstanceId: false`, DSH session id changed (`session-791c0609…` → `session-a599b7e9…`). Old DSH server kept running without a registry record (observed serving `127.0.0.1:58563` in the earlier attempt). Companion 0.4.0 and theme bridge (applied 45) did come back. Both attempts are preserved in `upgrade.json.attempts` (earlier a3fc876 + "Developer: Reload Window", corrected b2af9e8 + "Developer: Restart Extension Host"); see `screenshot-upgrade.png`. **Open product issue.** |
| D. Uninstall / retention | **PARTIAL** | Uninstall CLI reported success and `extensions.json` is `[]`, but the `odango-chan.skill-studio-0.4.0` directory still exists on disk immediately after uninstall (VS Code's deferred folder cleanup removes it on next launch). Retained in the isolated profile: instance dir `48d2b51…`, `home/` with `profiles/`, `sessions/`, `storages/`, `.anonymous-user-id`; deployed `companion/` 0.4.0; `credentials.patch.yml`; the dormant registry record `48d2b51….json`; `globalStorage/odango-chan.skill-studio/dsh-instances`. The recorded owned PID (cmd.exe wrapper, 35848) was already gone right after the window closed; the final build's reaper grace is 120 s, so the reaper-completed stop was **not** awaited inside the 45 s window of this check — the test-owned processes were then stopped by the harness. See `uninstall.json`. |
| E. Failure recovery | **NOT RUN** | The verification budget was consumed by re-running A/B/C on the final b2af9e8 artifact after the C command correction. No `failure-recovery.json`/screenshots exist; this check is unfinished, not failed. |
| Cleanup | **PASS** | All VS Code windows this check started are closed; no test-owned process left; the user's 5 DeepSeek Harness Desktop processes are alive with the same PIDs and creation times as the baseline (`baseline-processes.json`, `cleanup.json`). CDP 9436 is closed. CDP 9435 was already closed by the sibling agent itself; this run never killed or attached to it. |

## Why C fails (open issue)

The instance record stores the PID of the **cmd.exe launcher wrapper** (the direct
child the extension spawns). When VS Code terminates the extension host (window
reload or "Restart Extension Host"), the wrapper is gone by the time the new host
runs `restoreOwnedHost()`; the probe correctly reports `process-gone`, the record
and launch-token are cleaned up, and the extension starts a **new** instance while
the old DSH server process can survive as an orphan. Consequences: DSH session
identity is lost and an orphan DSH instance keeps running. This was reproduced
with both a full window reload (a3fc876) and the corrected exthost-restart command
(b2af9e8). The reaper-grace fix in b2af9e8 addresses a *slow adoption* race, not
this wrapper-death race.

## Intentionally retained on uninstall

The extension has **no uninstall hook** and does not delete user data. After
`code.cmd --uninstall-extension`:

- the per-window managed instance directory and its isolated `DSH_HOME`
  (`dsh-instances/<instanceId>/home` with `profiles/`, `sessions/`, `storages/`)
  are retained on purpose — they contain the user's DSH sessions;
- the deployed theme companion and `credentials.patch.yml` overlay stay under the
  instance directory;
- the instance registry record (dormant) and the launch-token SecretStorage entry
  can remain: they live under `globalStorage/odango-chan.skill-studio` and VS Code
  SecretStorage, outside the extension install directory. In this profile no
  attributable secret residue was enumerable via `storage.json` or `cmdkey /list`,
  so the residual token cannot be listed without VS Code's own API;
- the extension directory itself is removed by VS Code on the next launch
  (deferred cleanup), not synchronously by the CLI.

## Limitations

- A semantic **version upgrade** cannot be produced from one committed VSIX; C is
  an update-path rehearsal (same-version `--force` reinstall + restart).
- D did not wait through the final build's 120 s reaper grace, and E was not run.
- Screenshots are whole-window CDP captures; the DSH Chat is the right Secondary
  Side Bar.
- The user's real DeepSeek Harness Desktop (`C:\Users\z00587616\.dsh`, desktop
  PIDs 21232/32096/4812/17572/24100) was only read for process baselines; it was
  never stopped, restarted, or reconfigured. The sibling agent's window was never
  attached to or killed.

## Evidence files

- `vsix.json`, `vsix-files.txt` — check A
- `install.json`, `screenshot-install.png` — check B
- `upgrade.json`, `screenshot-upgrade.png` — check C (both attempts)
- `uninstall.json` — check D (partial)
- `baseline-processes.json`, `cleanup.json` — process isolation
- Driver script (scratch, not repo): `...\ui-round-productization\scripts\driver.cjs`
  plus `inspect-vsix.cjs`, `d-partial.cjs` and the CDP helper copy `cdp.cjs`.
