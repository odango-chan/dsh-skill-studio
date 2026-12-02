# CA Author panel POC

This slice of Issue #3 checks external Bundle activation and its main panel. **CA Author** is the candidate display name in DSH Web. The package and repository retain the `dsh-skill-studio` name.

Use DSH `841f76d3c51966375ebed9b25512ebce4ac02079` (`0.2.3-alpha.3`). From `poc/ca-author`, run:

```sh
node --test panel.test.mjs
npm install --prefix bundle --offline --ignore-scripts --no-package-lock --install-links
npm pack ./bundle --offline
```

In an isolated Web Profile, open **Plugins → Add plugin** and enter the packed `.tgz` file's absolute path. Enable the Bundle and open **CA Author** from the sidebar. Check the heading and the Host startup message. Disable the Bundle and check the sidebar entry disappears and the Host logs its disposal. Restart when the Profile asks. Treat launch URLs as secrets.

The standalone test checks the factory and matching Slot registrations. The pull-request workflow installs the archive through DSH’s native CLI in a disposable Web Profile and opens the sidebar entry in Chromium. The Plugins UI and unloading are separate manual checks. This slice has no Workspace editor, Agent tool, model setup, execution graph or deployment configuration.
