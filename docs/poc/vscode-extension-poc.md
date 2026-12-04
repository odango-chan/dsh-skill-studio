# SKILL Studio for VS Code — 最小插件 POC

> 状态：Desktop / Web 双宿主生命周期已修复；在本机 Windows 11 + VS Code Desktop 1.149.0 实机验收 PASS
> 分支：`feat/vscode-extension-poc`（PR #12，保持 OPEN / Draft，禁止合并）
> 版本：`0.1.2`
> 修复提交：`83fddac`（`fix(vscode): run SKILL Studio in the Desktop Node extension host`）
> POC 基线：`b352080c44defda1576108cd7a5a3fcf7dc0571f`

## 1. 本轮目标

只回答一个问题：**SKILL Studio 插件能否直接在 VS Code 中安装、激活并打开一个原生侧栏？**

本轮不接 DSH、不加载 CA Mode、不实现 Workspace 文件读写，不发布 Marketplace。

## 2. 实现选择：一个源码、两个宿主入口

| 运行环境 | 入口 | 扩展宿主 | 加载的产物 |
|---|---|---|---|
| VS Code Desktop | `package.json.main` | LocalProcess（Node Extension Host） | `dist/node/extension.js` |
| vscode.dev / github.dev / `@vscode/test-web` | `package.json.browser` | Web Worker Extension Host | `dist/web/extension.js` |

- 源码入口统一为 `vscode-extension/extension.js`（CommonJS）+ `diagnostics.js`。
- `npm run build` 用 esbuild 分别产出 `dist/node/extension.js`（`--platform=node --target=node20`）与 `dist/web/extension.js`（`--platform=browser --target=es2022`），均 `--format=cjs --external:vscode`。
- **不再声明 `extensionKind`。** VS Code 根据 `main` + `browser` 推导运行位置：Desktop 有 `main` 时进入本地 Node 宿主。
- VSIX 必须同时包含两个 bundle；`check-manifest` 与 CI 都会验证。

## 3. 根因：0.1.1 的无限加载

0.1.1 只提供 `browser` 入口，却同时声明：

```json
"extensionKind": ["ui"],
"browser": "./dist/web/extension.js"
```

VS Code Desktop 的宿主选择逻辑（`workbench.desktop.main.js` 内 `pickExtensionHostKind`）对
`extensionKind: ["ui"]` + 本地安装的组合直接返回 `LocalProcess`，于是扩展被放进 **Node 扩展宿主**，
而它的 manifest 里**没有 `main`**。

本机实测（隔离 Profile，安装 0.1.1 VSIX，`--log trace`）：

```
17:27:41.005 [trace] pickRunningLocation for odango-chan.skill-studio,
  extension kinds: [ui], isInstalledLocally: true, isInstalledRemotely: false,
  preference: None => LocalProcess
```

同时 `telemetry.log` 记录：

```
telemetry/activatePlugin { id: odango-chan.skill-studio, reason: onCommand:skillStudio.status }
telemetry/extensionActivationTimes { ..., outcome: "success" }
```

也就是 VS Code 认为“激活成功”，但**扩展代码一行都没有执行**。用探针扩展在真实扩展宿主里验证：

- `extension.activate()` resolved，`exports` 为空；
- `vscode.commands.getCommands()` 中没有 `skillStudio.open/status/showDiagnostics/retryView`；
- 执行 `skillStudio.status` 返回 `command 'skillStudio.status' not found`；
- 没有创建 “SKILL Studio” Output Channel。

因此：Activity Bar 图标来自 manifest 静态贡献，会正常出现；Webview View 没有 provider 注册，
侧栏就永远停在加载动画；“Show Running Extensions” 显示已激活也是同一个原因——激活从未真正运行，
但状态被记为成功。

### 3.1 为什么不是 Git / File Watcher / UtilityProcess 错误

用户日志里的 `GitService delegate is not set`、`UtilityProcessWorker terminated unexpectedly with code 3221225477`、
`File Watcher ... ETERM` 与 `Creating lazy extension host (LocalWebWorker). Reason: contains 1 extension(s): pomdtr.excalidraw-editor`
都发生在 VS Code 自身或其它扩展（excalidraw 是真正的 Web 扩展）的路径上。它们可以解释“为什么 Web Worker 宿主被创建”，
但不能解释 SKILL Studio 的行为。SKILL Studio 的关键事实是：它被分配到了 `LocalProcess`，而该宿主没有任何入口可加载。
隔离 Profile 中只安装 SKILL Studio 时，上述 VS Code 错误完全不出现，但无限加载仍 100% 复现，这排除了宿主自身噪声的归因。

### 3.2 二次问题：Restricted Mode 会隐藏扩展

实机验收时发现：把扩展装进一个新的、未受信任的文件夹窗口后，SKILL Studio 图标与视图完全不出现。
原因是 manifest 没有声明 `capabilities.untrustedWorkspaces`，VS Code 默认认为扩展不支持受限模式，
于是整个扩展被禁用。POC 只渲染本地视图，不需要工作区信任，因此 0.1.2 显式声明支持。

## 4. 修复内容（0.1.2）

代码：

- `vscode-extension/package.json`
  - 版本 `0.1.2`；新增 `main: ./dist/node/extension.js`，保留 `browser: ./dist/web/extension.js`；
  - 删除 `extensionKind: ["ui"]`；
  - 新增 `capabilities.untrustedWorkspaces.supported = true` 与 `capabilities.virtualWorkspaces.supported = true`；
  - `build` = `build:web` + `build:node`；新增 `test:desktop`。
- `vscode-extension/extension.js`
  - 生命周期日志增加 `extensionVersion`、`hostKind`、`vscodeVersion`；
  - activate 用 try/catch 包裹：失败时写日志、`showErrorMessage` 并继续抛出，不再静默；
  - 先注册 `status` / `showDiagnostics`，再注册 Provider，保证 Provider 失败时诊断命令仍可用；
  - Webview 解析后启动 8 秒渲染看门狗：页面未回报 `rendered` 时替换为明确错误页，不再无限加载；
  - `Retry View` 会先打开视图并等待 `resolveWebviewView`，再重新注入 HTML；
  - 视图 dispose 时释放监听器与看门狗。
- `vscode-extension/diagnostics.js`
  - 新增 `computeHostKind()`：`desktop-node` / `desktop-web-worker` / `web-worker`；
  - 状态新增 `extensionVersion`、`hostKind`、`vscodeVersion` 字段。
- `vscode-extension/scripts/check-manifest.mjs`
  - 拒绝只含 `browser` 的 manifest、拒绝任何 `extensionKind`、拒绝缺失 bundle；
  - 断言两个 bundle 内确实包含生命周期代码，断言 `untrustedWorkspaces` / `virtualWorkspaces` 支持；
  - 断言 `.vscodeignore` 不会排除 `dist/`。
- `.vscodeignore`：打包时排除原始 `extension.js` / `diagnostics.js`，只交付 bundle。

测试与 CI：

- `test/suite/*`（Web Worker 宿主，`@vscode/test-web` + Chromium）：生命周期单元测试、宿主识别、错误页转义、
  激活与命令注册、视图渲染到 `rendered`、Retry View 重新渲染。
- `test/desktop/suite/*`（真实 VS Code Desktop，`@vscode/test-electron`）：断言 `hostKind === "desktop-node"`、
  `extensionVersion`、视图渲染到 `rendered`、Retry View、Show Diagnostics。
- `.github/workflows/vscode-extension-poc.yml`：构建双 bundle → manifest 检查 → Web 测试 → xvfb + Desktop 测试 →
  打包 VSIX → 校验 VSIX 内同时存在 `dist/node` 与 `dist/web` → 上传 artifact。

## 5. 安装与测试

### 5.1 构建与本地自动测试

```sh
cd vscode-extension
npm install
npm run build
npm run check

npx playwright install chromium
npm run test:web      # Web Worker 宿主
npm run test:desktop  # 真实 VS Code Desktop（首次会下载 VS Code）
```

`test:desktop` 需要真实窗口，Linux 上要用 `xvfb-run -a npm run test:desktop`；Windows/macOS 直接运行即可。
如果命令行环境里存在 `ELECTRON_RUN_AS_NODE=1`（部分 agent/CI shell 会设置），测试脚本会自动移除，否则 Electron 会以 Node 方式启动并拒绝 VS Code 参数。

### 5.2 安装 VSIX 到 VS Code Desktop

```sh
npm run package:vsix
code --install-extension .\skill-studio-0.1.2.vsix --force
```

安装后重载窗口（或新开窗口），点击 Activity Bar 的 SKILL Studio 图标，或执行命令 **Open SKILL Studio**。

### 5.3 诊断命令

- **SKILL Studio: Check Status**：返回结构化快照（含 `extensionVersion`、`hostKind`、`vscodeVersion`、`phase`）。
- **SKILL Studio: Show Diagnostics**：直接打开 SKILL Studio Output Channel 并打印快照。
- **SKILL Studio: Retry View**：重新注入 Webview HTML 并重新等待 `rendered`。

生命周期阶段：`extension-activated` → `provider-registered` → `view-resolved` → `html-assigned` → `rendered`；异常为 `error`。

## 6. 验收矩阵（本机实际结果）

| 项目 | 方法 | 结果 |
|---|---|---|
| 0.1.1 无限加载复现 | 隔离 Profile 安装 0.1.1 VSIX + 探针驱动 | 复现：`[ui] => LocalProcess`、命令未注册、无 Output Channel |
| 根因对照实验 A | 去掉 `extensionKind`（仍仅 `browser`） | `[web] => LocalWebWorker`，`phase=rendered` |
| 根因对照实验 B | `main` + `browser`（无 `extensionKind`） | `[workspace] => LocalProcess`，`phase=rendered` |
| 0.1.2 Desktop 自动测试 | `npm run test:desktop` | PASS（4/4，`desktop-node`、`rendered`、Retry、Show Diagnostics） |
| 0.1.2 Web 自动测试 | `npm run test:web` | PASS（6/6） |
| VSIX 内容 | `vsce package` 输出 | 含 `dist/node/extension.js`、`dist/web/extension.js`、图标 |
| 真实 Profile 安装 | `code --install-extension skill-studio-0.1.2.vsix` | 安装成功，`--list-extensions` 显示 `0.1.2` |
| 真实 Profile 打开侧栏 | 点击 Activity Bar SKILL Studio 图标 | PASS：侧栏显示 “Webview rendered successfully.” |
| 真实 Profile 生命周期 | ExtHost 日志 + Output Channel | `_doActivateExtension ... activationEvent: 'onView:skillStudio.welcome'`；`phase: rendered`、`hostKind: desktop-node`、`extensionVersion: 0.1.2` |
| Restricted Mode | 未受信任的新窗口 | 0.1.2 声明 `untrustedWorkspaces` 后可正常加载 |
| 远端 CI | GitHub Actions run `47312109959`（head `97c478d`） | PASS：双 bundle 构建与 manifest 检查、Web 测试、xvfb + Desktop 测试、VSIX 打包与内容校验、artifact 上传全部成功 |
| CI artifact 一致性 | 下载 `skill-studio-vscode-poc-vsix` | `dist/node/extension.js`、`dist/web/extension.js`、`package.json` 与本地构建 SHA256 完全一致 |

## 7. 本机实机验收记录

环境：

- Windows 11（10.0.26200），VS Code Desktop `1.149.0`（commit `fd90a6deb0`），x64；
- 扩展以 VSIX 安装到默认用户 Profile：`~/.vscode/extensions/odango-chan.skill-studio-0.1.2`。

真实 Profile 日志证据：

```
2026-12-04 17:57:53.129 [info] ExtensionService#_doActivateExtension odango-chan.skill-studio,
  startup: false, activationEvent: 'onView:skillStudio.welcome'
```

Output Channel “SKILL Studio”（可在 Output 下拉中直接选择）：

```
view.resolve.started  { ..., "extensionVersion":"0.1.2","hostKind":"desktop-node","vscodeVersion":"1.149.0", "phase":"view-resolved" }
view.html.assigned    { ..., "htmlAssigned":true, ..., "phase":"html-assigned" }
view.rendered         { ..., "rendered":true,"lastError":null,"extensionVersion":"0.1.2",
                        "hostKind":"desktop-node","vscodeVersion":"1.149.0","phase":"rendered" }
```

侧栏内容实际显示：品牌、“SKILL Studio is open in this VS Code workspace.”、“Webview rendered successfully.”。

## 8. 当前边界与未解决项

- 本 POC 只验证 VS Code 原生扩展宿主、Webview 生命周期和诊断能力；不接 DSH，不读写 Skill 文件。
- 真实 vscode.dev Sideload（HTTPS + 本地证书）仍需在信任本地证书的机器上人工确认；`test:web` 只覆盖本地 Web Worker 宿主。
- 远端 CI 已在本修复提交 `97c478d` 上 PASS（run `47312109959`，push 与 pull_request 两个 event 均 success），详见第 6 节。
- 已在运行中的旧窗口若仍加载旧版本扩展，需要重载该窗口一次；新开窗口会直接使用 0.1.2。
- 未发布 Marketplace，未合并 PR #12（保持 OPEN / Draft）。
