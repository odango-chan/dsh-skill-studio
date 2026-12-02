# Online Deployment Blueprint

The full online Studio is a hosted DeepSeek Harness Web application with the `dsh-skill-studio` plugin installed.

## Current status

Blueprint only. No deployment target, server, domain, secret, persistent volume or running service has been configured. Do not report this as deployed.

## Required deployment shape

1. Run the pinned DSH version with `dsh --profile web` on a controlled server. Keep the listener on loopback for a same-host reverse proxy.
2. Install a pinned Studio Plugin Bundle into the selected DSH profile.
3. Put an HTTPS reverse proxy in front of DSH Web.
4. Configure `--public-url` and `--trusted-host`. Preserve the browser-facing Host, forward WebSocket upgrades, and verify the private launch-token exchange. Keep the token and session cookie out of shared logs and evidence.
5. Persist DSH_HOME/Profile and Workspace/Skill files outside the ephemeral container layer.
6. Keep model/provider credentials on the server.
7. Restrict access to named trusted users until workspace isolation and execution authorization are verified.
8. Test browser access, plugin lifecycle, save/reopen, restart recovery, upgrade and rollback.

## GitHub Pages

GitHub Pages may host documentation or static read-only previews. It cannot host the DSH Host/Agent process or execute Python Skill code; it is not the full online product.

## Safety

The Python-native Skill model is trusted code and has no sandbox guarantee. Do not expose a shared public service that executes arbitrary uploaded Python.

See [online deployment architecture](../docs/architecture/在线部署与持久化.md) and [SR-007](../docs/SR/SR-007-在线部署与Workspace持久化.md).
