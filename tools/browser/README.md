# Browser acceptance scripts

These scripts drive a running DSH Web page with Playwright for the native SKILL
Studio acceptance record in [`docs/evidence`](../../docs/evidence/README.md).
They are not part of the Bundle and are not loaded by DSH.

```sh
cd tools/browser
npm install          # Playwright 1.56.1
npx playwright install chromium

# from tools/browser, after launching an isolated DSH Web instance:
node native-evidence.mjs  'http://127.0.0.1:4175/?token=…'
node native-lifecycle.mjs 'http://127.0.0.1:4175/?token=…'
```

Both scripts assume the isolated profile already has a `dsh-skill-studio`
Workspace pointing at this checkout (the sample Skills are under
`examples/workspace`); the commands that create that profile and start `dsh web`
are in `docs/evidence/README.md`.

`native-evidence.mjs` writes the current screenshots into `docs/evidence`:
the entry panel, the native Source tab beside DSH's Document Preview, the
official workspace navigator, YAML and Python files, dark mode, 900×640, a
Session switch, a reload/reopen, and the icon sizes the host requests.

`native-lifecycle.mjs` prints the facts behind Session isolation and reopen:
the Studio's per-Session right-Sidebar tabs, the absence of Studio surfaces
after switching to another Session, the per-Session persisted layouts, and the
tab count before and after reopening the same Skill.

The scripts read Studio's read-only `window.__dshSkillStudio.controller
.debugState()` diagnostic (tab identities, mounted Session, Studio layouts).
It exposes no write path and exists only for acceptance automation.
