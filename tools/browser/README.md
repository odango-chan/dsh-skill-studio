# Browser acceptance scripts

These scripts drive a running DSH Web page with Playwright for the SKILL Studio
acceptance record in [`docs/evidence`](../../docs/evidence/README.md). They are
not part of the Bundle and are not loaded by DSH.

```sh
cd tools/browser
npm install          # Playwright 1.56.1
npx playwright install chromium

# from the repository root, after launching an isolated DSH Web instance:
node tools/browser/acceptance.mjs 'http://127.0.0.1:4175/?token=…' docs/evidence
node tools/browser/race.mjs      'http://127.0.0.1:4175/?token=…' docs/evidence
node tools/browser/race-session.mjs 'http://127.0.0.1:4175/?token=…' docs/evidence
node tools/browser/lifecycle.mjs 'http://127.0.0.1:4175/?token=…' \
  packages/skill-studio <web-log> docs/evidence
node tools/browser/visual.mjs    'http://127.0.0.1:4175/?token=…' docs/evidence
```

`acceptance.mjs` creates a fresh Session in the repository Workspace, walks the
echo/transfer samples, and captures the light/dark/narrow/error states.
`race.mjs` delays read A through Playwright's HTTP interception and verifies
that a later selection B survives A's late answer. `race-session.mjs` delays a
read in Session A, switches to Session B, and verifies B stays idle.
`lifecycle.mjs` uninstalls
and reinstalls the Bundle through the Plugins page. `visual.mjs` captures a
native Plugins panel in both themes plus keyboard focus evidence.

The scripts assume the isolated profile already binds a Workspace pointing at
this checkout; see the commands in `docs/evidence/README.md`.
