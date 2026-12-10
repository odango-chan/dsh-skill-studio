# VS Code 中的 SKILL Studio：一个扩展、一个主题资产源、按窗口管理的 DSH

> **历史记录（2026-12-08）。§9.4 中“extension-host reload 恢复未通过”的结论已被后续工作取代：**
> PR #18 的服务身份/先恢复后清理硬化、PR #26 的跨进程 claim 与打包路径修正之后，最终构建已重新
> 通过真实 Windows GUI 的 Extension Host Restart 恢复验收。最新结论见
> `docs/evidence/vscode-lifecycle/README.md` 与 `docs/evidence/integration/README.md`；
> 本文的 §9.4 保留为当时的失败记录，不再代表当前状态。


状态：**0.4.0 基线：IMPLEMENTED · 自动化套件 PASS · Windows GUI 验收 PASS（见 §9.1–§9.2）**
本轮（2026-12-08 UI 收敛轮）：**两项 UI 整改已实现并通过真实 Windows GUI 验收；生命周期收尾中 extension-host reload 恢复仍未通过（见 §9.4），因此 0.4.0 不能宣称"全部验收通过"。** 真实 GUI 证据见 §9.3，未解决问题见 §9.4。
扩展 `odango-chan.skill-studio` 0.4.0 · Companion `@odango-chan/dsh-skill-studio-theme-bridge` 0.4.0
DSH `0.2.2-rc.5`（client protocol 4）· VS Code Desktop `1.149.0`（Windows 11 x64）

本文取代 [`vscode-dsh-chat.md`](./vscode-dsh-chat.md)（0.2.0）只覆盖传输层的范围，并替换 0.3.0 中"复用用户已启动的 DSH"的设计。产品规则现已落到代码：**用户自己启动的 DSH 永远不会被发现、被采用、被主题化或被停止。** 每个 VS Code 窗口启动并拥有自己的隔离实例。

2026-12-08 的 UI 收敛轮在 0.4.0 基线上把右侧面板与预览交互收敛为最终形态，对应两个整改任务：

| Issue | 范围 | 设计归档 |
|---|---|---|
| [Issue #16](https://github.com/odango-chan/dsh-skill-studio/issues/16) | 精简 DSH Chat 外壳、收敛右侧面板布局 | PR [#17](https://github.com/odango-chan/dsh-skill-studio/pull/17) 的 F00 §F00.05 |
| [Issue #15](https://github.com/odango-chan/dsh-skill-studio/issues/15) | 源码优先、按需预览的原生编辑器交互 | PR [#17](https://github.com/odango-chan/dsh-skill-studio/pull/17) 的 F03 §F03.04 |

PR #17 归档的是**设计**（F00 §F00.05、F03 §F03.04、`docs/design/01` §2.3/§4.2），不是实现或验收记录；本文是 POC 层的合并记录：既保留 0.2.0 → 0.4.0 已验证的事实与历史，也记录本轮最终架构、平台事实、验收标准与证据位置。**DSH Web / Cordis Client 的原生双 Pane 设计（F03 §F03.00–§F03.03）属于另一种宿主形态，不是本文 §7 的 VS Code Desktop 交互。**

本轮边界：只改 VS Code Desktop 扩展的 Webview 外壳与预览交互；不修改 DSH 上游 Web UI，不重写 Chat，不 Patch VS Code Workbench。本文中所有 `TODO(lead): ...` 都是等待 lead 用真实 GUI 证据回填的占位符，不得当作已验证事实引用。

---

## 1. Gate 0 — 对已安装 DSH 的实测能力边界

以下事实全部读自运行中的安装（`%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\app.asar\dsh`，CLI `0.2.2-rc.5`），并用一次性探针验证过；没有一条来自旧 API 或博客推断。

| 能力 | 实测结论 | 证据 |
|---|---|---|
| 第三方主题服务 | `@deepseek-ai/dsh-client-ui-theme` 提供 `ctx.theme`；扩展点是 `overrideTokens(source, tokens)` | `src/client/index.ts:372-397`；由 `dsh-web-app/cordis.patch.yml` 的 `ui-theme` 行挂载 |
| Token 值形状 | `Record<string, { light: string, dark: string }>`；裸字符串会抛 `TypeError`；以同一个 `source` 重复调用会替换该层并以更高的 seq 重新入栈（旧 disposer 变成 no-op） | `validateOverrides` `:493-513`、`composeActive` `:424-433` |
| Token 名称 | **不做校验**：拼写错误会变成一个没有诊断的惰性自定义属性 | `:493-513`；只有 `exportInspectTokens()` 暴露目录 |
| 呈现方式 | 随包 presenter 把激活快照写成 `<body>` 上的内联 CSS 变量，设置 `body[data-ds-dark-theme]`、`html[data-ds-theme-source]`、`html.style.colorScheme` | `dsh-client-ui-layout/src/client/theme-presenter.ts` |
| 字体 API | `setFontSize`/`setFontFamily`/`setTheme` 会**写入持久用户设置**（active profile 的 `cordis.patch.yml`）；角色范围 text 10–22、code 10–16、terminal 10–20 | `src/theme-settings.ts`；`dsh-config-editor/README.md:67` |
| 客户端插件加载 | `--patch <path>` 是文档化的、可重复的 **per-process** 加载覆盖；插入的相对路径以 patch 文件为锚；client 行需要一个带 `dsh.client` + `./client` 导出的包 | `dsh --help`、`dsh/src/args.ts:170`；`client-modules/src/index.ts:891-935` |
| 官方插件安装 | `dsh plugin --profile <name> add <spec>` 持久安装到 profile（`package.json`、`.plugin-manager/`）；**不存在 per-instance 安装位置** | `dsh/src/plugin.ts`、`plugin-manager/src/operations.ts:597-610` |
| `DSH_HOME` | `$DSH_HOME` 或 `~/.dsh`；sessions、storages、attachments、logs、profiles 都在其下；sessions 以工作目录为键 | `dsh-home-paths/src/index.ts:124-137`、base patch `:138-141` |
| `DSH_HOME` 隔离 | 第二个完全隔离的 home 可以无人值守启动：`DSH_HOME=<dir> dsh --profile <p> --from-default-profile web --port 0`。不需要 pnpm/network；新 profile 没有凭据 | Gate 0 探针验证两次 |
| 不复制凭据的共享 | `@deepseek-ai/dsh-credentials-local` 接受 `path`；一个指向用户 `.credentials.yaml` 的 per-process 覆盖让隔离 host 解析同一组 `refs`（API keys）与 `records`（账号授权、浏览器会话 secret），**不创建、不修改任何文件** | `credentials-local/README.md:42-47`；探针：隔离 home 内没有 `.credentials.yaml`，真实文件 mtime 不变，HTTP 200 |
| Provider/model 配置 | 不是凭据，位于 profile patch；必须来自 per-process `--patch` 覆盖（或写 profile） | Gate 0 §3.6 |
| 多实例 | `dsh web` 支持 `--port 0` 与独立 `DSH_HOME` 的并发 host；Desktop app 有 Electron single-instance lock，第二个 Desktop host 无法启动 | `web` 启动文档；`app.asar/lib/main.js:14460` |
| Loopback handshake | 匿名 `/` → 401；`?token=` → 303 + `Set-Cookie: dsh-auth-…; HttpOnly; SameSite=Strict`，HMAC 绑定 authority | 实测验证 |
| 兼容性 | 先由 `engines.dsh` 单独决定，其次 `dsh` peers，`semver` 含 prerelease；安装与启动时检查；companion 未声明这类约束 | `app-boot/src/plugin-compatibility.ts` |
| 外部→客户端消息 | DSH **没有**从另一个进程推送到 client plugin 的 API；被嵌入的 frame 只能使用 plugin 自己实现的 `postMessage` | Gate 0 §1.7 |

**由此设计必须绕开的结论：** 外观只能从 DSH client graph 内部修改，所以 companion 必须按进程加载；DSH 没有 per-instance 安装目录，所以 `--patch` 是唯一受支持的 per-instance 部署方式；持久的字体设置不能被嵌入方写入。

---

## 2. 架构 — 一个安装入口，两个插件生态

```text
SKILL Studio VSIX  (odango-chan.skill-studio 0.4.0) —— 用户唯一需要安装的东西
│
├── contributes.themes            SKILL Studio Light / SKILL Studio Dark（各 206 个 colour id）
├── contributes.iconThemes        SKILL Studio File Icons（14 个 SVG，路径已校验）
├── contributes.markdown.previewStyles
├── Secondary Side Bar view       skillStudio.dshChat（真实 DSH Web UI）
│
├── DSH Host Manager              chat/launcher.js · chat/instances.js · chat/view.js
│   ├── launcher                  文档化的 `dsh --profile … --patch … --host 127.0.0.1 --no-open --port 0`
│   ├── instance registry         每个实例一条 JSON 记录 + 启动 URL 存 VS Code SecretStorage
│   ├── ownership verification    记录 owner + PID + 创建时间 + exe + 命令指纹 +
│   │                             在记录的 authority 上兑换 launch token
│   ├── isolated home             每个窗口 `<globalStorage>/dsh-instances/<id>/home`
│   └── lifecycle                 reopen → 复用 · EH reload → 恢复 · window close → reaper
│
├── Theme Bridge                  chat/shell.js · theme/sync.js
│   ├── measurement               在 Webview 内测量解析后的 `--vscode-*` 颜色与计算后的 UI 字体
│   ├── payload                   schema 1.0、revision、themeKind、45 个 alias/specific token、fonts
│   └── transport                 只向被嵌入的 DSH 文档发送校验过的 `postMessage`
│
└── dsh-companion/                按实例从 VSIX 部署（永不安装进 profile）
    ├── package.json              dsh.client = web，版本 == 扩展版本（强制）
    ├── index.js                  host 半边（必须存在，才会提供 client 半边）
    ├── client.js                 真实 DSH client plugin：
    │                             ctx.theme.overrideTokens(source, tokens)、payload 校验、
    │                             revision 防重放、官方服务应用、dispose
    └── cordis.patch.yml          随包覆盖层（bundled 形态）

受管 DSH 实例（每个 VS Code 窗口一个，由扩展启动）
│
├── DSH Web UI                    真实 Agent、sessions、流式回复、工具、审批、模型切换
├── SKILL Studio Theme companion  以 `--patch <instance>/companion/cordis.patch.yml` 加载
└── 隔离 DSH_HOME                 sessions/storages/logs/plugins 对每个窗口私有；
                                  用户的凭据文档与模型配置通过额外两个 per-process `--patch`
                                  覆盖只读共享
```

`dsh-companion/` **不是**第二个面向用户的插件：它是同一产品的一个模块，随 VSIX 发布，并自动部署进扩展拥有的实例。

---

## 3. DSH 主题 Companion（`skill-studio-dsh-theme`）

### 3.1 生命周期

```text
activate（Cordis 行，inject: ["theme"]）
      ↓
标记文档，安装父窗口消息监听（ctx.effect）
      ↓
向嵌入它的 shell 报告 `skill-studio/theme-bridge-ready` + version
      ↓
接收 `{ schemaVersion, source, revision, themeKind, tokens, fonts }`
      ↓
校验 → ctx.theme.overrideTokens("skill-studio-theme-bridge", tokens)（替换，绝不堆叠）
      ↓
应用 DSH 字体变量 + data-ds-dark-theme / data-ds-theme-source / color-scheme
      ↓
回复 `skill-studio/theme-state` { strategy, applied, revision, dropped, typography, error }
      ↓
dispose：释放 override 层，移除它设置过的每个变量/属性
```

### 3.2 Payload 契约（`docs` 级；由 `theme/sync.js` + `chat/shell.js` 实现）

```ts
interface SkillStudioThemePayload {
  schemaVersion: "1.0";
  source: "vscode";
  revision: number;                 // 单调递增；更旧的 revision 会被拒绝
  themeKind: "light" | "dark" | "high-contrast" | "high-contrast-light";
  dark: boolean;
  highContrast: boolean;
  colors: { canvas: string; foreground: string; secondary: string; border: string; accent: string };
  tokens: Record<string, { light: string; dark: string }>;   // 45 个 DSH alias/specific token
  fonts: null | {
    uiFamily: string; uiSize: number;          // 从渲染后的 workbench 测量
    editorFamily: string; editorSize: number;  // editor.fontFamily / editor.fontSize
    editorWeight?: string; editorLineHeight?: number;
  };
}
```

companion 强制执行的校验：顶层键集合必须恰好等于已知集合（未知字段被拒绝）；`schemaVersion === "1.0"`；`source === "vscode"`；整数 `revision` 严格大于上次应用值；`themeKind` 必须是已知值；`dark` 为布尔；`tokens` 为对象；`fonts` 可为 null；token 名必须在随包 allow-list 中，或被实时 `exportInspectTokens()` 报出；值必须是非空的 `{light,dark}` 字符串对；字号会被 clamp 进 DSH 的范围。消息信封可以携带 `nonce`；DSH 0.2.2-rc.5 不会把行 `config` 交付给 client 半边，所以 companion 报告 `nonceConfigured: false`，改为依赖 revision + parent-origin + sender 检查。旧 payload 的重放会被 revision 规则拒绝。

### 3.3 Companion 绝不做的事（也确实没做）

- 从不调用 `setFontSize`/`setFontFamily`/`setTheme`：那些会持久写进用户的 DSH profile。
- 从不从外部覆盖用户 DSH 页面上的 DSH 自定义属性；字体变量设置在它本来就合法属于的文档上，位置与 DSH 自己的 presenter 一致。
- 从不触碰 DOM 结构、注入 `<style>/<script>` 或使用 `!important`。
- dispose 时移除自己的 override 层与它添加过的每个属性/变量，所以卸载或禁用后会恢复 DSH 原生主题。
- 2026-12-08 硬化后，**运行时禁用主题同步也会立即撤销已应用的调色板**：host 在 `skillStudio.themeSync.enabled: false`、兼容性 fail-closed 或 companion 不可用时向 shell 发送 `enabled: false`，shell 停止自己的 repaint observer，并通过同一 parent-origin/nonce 通道把 `skill-studio/theme-clear` 转发给 companion；companion 的 `clearTheme()` 释放 override 层并清理字体/属性。重新启用会重新应用一份新 payload。此前该 clear 消息只有 companion 侧 handler、没有发送方（消息类型还拼写不一致），现已统一并加入测试。

---

## 4. 从 `ca-skill-studio-demo` 迁移的主题资产

| 资产 | 结果 |
|---|---|
| `skill-studio-light-color-theme.json` | 保留 134 个原始 colour key，新增 72 个 → 206 个 |
| 14 个 SVG | 逐字节相同的副本 |
| `skill-studio-file-icon-theme.json` | 逐字节相同；每个 `iconPath` 都能解析（有断言） |
| `skill-studio-markdown-preview.css` | 已迁移，随后修正（见下） |
| **新增** `skill-studio-dark-color-theme.json` | 同 206 个 id 的配套暗色主题：`#15171B` 画布 / `#1B1E24` 面板 / `#22262E` 高层 / `#2FB39C` 青色 |

修正项：删除 14 个 `skill*` 语义 token（没有 VS Code 语言会发出它们，原本只在 Theia 使用）、把 `statusBar.offline*` 改名为 `statusBarItem.offline*`、移除被钉死的 light `color-scheme`、把 5 个硬编码的浅色表格色替换为从 `--vscode-*` 派生的值、移除一个从未被贡献的变量。Theia shell 覆盖层与 vendored 的 `skill-studio-languages` 语法未迁移（旧记录里有解释；两者在 VS Code 中要么冗余、要么不受支持）。主题保持可选，不强制（`configurationDefaults` 为空，manifest 检查会在任一主题 id 出现时让构建失败）。

---

## 5. 主题桥接 — VS Code 是唯一真源

`activeColorTheme` 只暴露*类型*，所以 shell（在渲染后的 Webview 内）测量解析后的 `--vscode-*` 颜色与计算后的 UI 字体，再用 `theme/sync.js` 提供的 token 映射构建 payload（单一真源；shell 不携带第二份硬编码列表）。编辑器字体、字重、行高是只有 extension host 能读的设置，所以它们随一条 `postMessage` 进入 shell。

在真实 GUI 中实测：

| 切换 | 结果 |
|---|---|
| SKILL Studio Light | 45 个 token，`--dsw-alias-bg-base #ffffff`、`label-primary #20314a`、`border-l1 #e1e7ef`，menu/bubble/code-block token 均已设置 |
| SKILL Studio Dark（实时切换） | `data-ds-dark-theme`、`#15171b` 画布、`#e6ebf2` 文本、`#2c313a` 边框 —— **同一文档（`performance.timeOrigin` 未变）** |
| High Contrast | `#000000` 画布、`#ffffff` 文本、`#6fc3df` 对比边框 |
| `editor.fontSize` 14 → 20 | `--dsh-code-font-size` 14 px → 16 px（被 clamp）实时生效，UI 文本保持 13 px，**无 reload** |
| 窄宽度 600/400/300 px | frame 重排 558 → 358 → 258 px，无横向溢出，每个宽度下 composer 都在 |

UI 字体与编辑器字体保持分离：文本使用测量出的 workbench 字体栈（`Segoe WPC/Segoe UI`），代码使用 `editor.fontFamily`（`Consolas`）。字重与行高随 payload 传递并由 companion 报告；DSH 0.2.2-rc.5 没有可应用它们的已验证 token，所以不会被悄悄映射到不相关的属性上。

> 上表窄宽度数据是 **0.4.0 基线**（Webview 带 26 px Header，且文档继承 VS Code 默认的 20 px 左右内边距）的实测。本轮删除外壳 Header 并把 `html, body` 内边距归零后，实测 iframe 宽度为 **598 / 398 / 298 px**（见 §7.2 与 §9.3 的真实 GUI 证据）。

安全：桥接只接受 `event.source` 是真实父 frame（且 `window.parent !== window`）、报告的祖先 origin 匹配、revision 更新的消息。服务该 frame 的 adapter 只绑定 `127.0.0.1`；frame 的 document/subresource 加载要过 fetch-metadata 策略；其他所有客户端都需要 per-start secret；外部 `Origin` 会被拒绝且不带 CORS；`__status` 暴露健康状态与计数，但不含 cookie 或 launch token。

---

## 6. 受管 DSH 实例 — 所有权、隔离、生命周期

### 6.1 永不复用的来源

| 来源 | 行为 |
|---|---|
| 用户自己启动的 DSH Desktop | 永不被发现、采用、主题化或停止 |
| 用户自己启动的 `dsh web` | 同上 |
| 另一个应用启动的 DSH | 同上 |
| 另一个 VS Code 窗口拥有的 DSH | 永不被抢占（带其他 window id 的活跃记录会被忽略） |
| Chat 关闭后本窗口自己的实例 | 复用 |
| extension-host reload 后本窗口自己的实例 | 身份验证通过后恢复 |

产品里已经没有端口扫描、`DSH_WEB_URL` 探测或凭据文档抓取；旧的 `serverUrl`/`hostMode`/`autoStart` 设置已从 manifest 删除。

### 6.2 一个实例的身份

`<globalStorage>/dsh-instances/<instanceId>.json`：

```json
{
  "schema": 1, "instanceId": "…", "owner": "odango-chan.skill-studio",
  "windowId": "<vscode.env.sessionId>", "windowProcessId": 1234,
  "workspaceKey": "<sha256 of workspace folders>", "workspaceFolders": ["file:///…"],
  "pid": 4321, "processCreationTime": "2026-12-08T…Z", "executablePath": "C:\\…\\cmd.exe",
  "launcher": "dsh-desktop-cli", "commandFingerprint": "<sha256(launcher+args)>",
  "args": ["--profile","skillstudio","--patch",…], "dshHome": "…\\home", "profile": "skillstudio",
  "authority": "127.0.0.1:64217", "port": 64217, "nonce": "…",
  "startedAt": "…", "heartbeatAt": "…", "state": "running",
  "extensionVersion": "0.4.0", "dshVersion": "0.2.2-rc.5"
}
```

launch URL（含一次性 token）存在 **VS Code SecretStorage**，绝不写进记录或日志。验证要求：owner id 匹配、进程存活、**创建时间**与可执行文件路径匹配（防止 PID 复用）、记录的 authority 正是它在服务的那个、保存的 launch token 仍能在该 authority 兑换会话 cookie。`taskkill` 只对通过验证的记录执行 —— 绝不按进程名杀。

### 6.3 隔离

每个窗口有自己的 `DSH_HOME`（`…/dsh-instances/<id>/home`），从随包的 `web` 模板（`--from-default-profile web`）创建，并通过 `--profile skillstudio` 使用。也就是说**每个窗口的 sessions、storages、logs 与插件树都是分开的**。另外两个 per-process 覆盖提供：

1. `credentials.patch.yml` —— `@deepseek-ai/dsh-credentials-local` 的 `path` 指向用户的 `.credentials.yaml`（本扩展只读；不复制、不写 profile）。
2. 用户已有的模型配置 —— 他们的 DSH Desktop profile patch，只读；当它声明 `agent-default-model` / `llm-pi-ai` / `llm-deepseek` 时使用（否则回退到 `web` profile 的 patch）。

实测：一个没有自己凭据文件的隔离实例完成了一次真实模型轮次（`deepseek-v4.1-flash`，`1 turns 1 steps · 272 tok/s`），证明共享凭据引用与模型路由都工作。整个过程中 DSH Desktop app 一直在运行，未被触碰。

已知限制：不复制用户的 secret 文件就无法做到完整的*凭据*隔离，而复制是被禁止的；记录仍共享用户的凭据文档。Session 按窗口隔离是设计使然，因此一个窗口看不到用户 Desktop 的 sessions。

### 6.4 生命周期

| 事件 | 行为 |
|---|---|
| Chat 隐藏/显示 | adapter 与实例存活；重新打开时复用（`dshChat.connect.reused`） |
| VS Code 窗口关闭 | 记录标记为 `dormant`；一个分离的 reaper（`resources/reap-instance.ps1`）等 **120 s**（`REAPER_GRACE_SECONDS`，为慢速 extension-host reload 留出余量），重新验证 PID + 创建时间 + 可执行文件路径后只停止该进程树 |
| extension host 被 reload | reaper 看到记录被收养（`state: running`）后退出；新 host 重新验证身份、**重新验证 DSH 兼容性**并恢复同一个 instance id（因此 reload 后主题同步仍然是 active，而不是显示 `not-checked`）。**⚠ 2026-12-08 复测：此路径当前未通过** —— 用正确的 `Developer: Restart Extension Host` 命令重启后，managed DSH 子进程未存活到可被收养，登录 `dshChat.instance.restore.failed` 并启动新实例；旧的 "PASS" 来自不存在的命令标题（未真正 reload）。见 §9.4 问题 1。 |
| 实例被用户杀掉 | 下次 connect 验证失败 → 清理/标记陈旧记录 → 启动一个**新的** owned 实例 |
| `stopOnExit: false` | 实例保持运行，其记录被移除，之后永不被重新附加或杀掉 |
| Chat close | 永不停止实例 |
| 用户执行 Stop / Reconnect 清理 / janitor 回收 | 一律走同一条 verified-stop 策略：只有 PID + 创建时间 + 可执行文件路径全部匹配才允许 `taskkill /T /F`；进程已消失只清理记录与 SecretStorage；身份不匹配（PID 复用）、可执行文件不匹配或探测不可用一律**不杀**，记录标记 `stale` 留给后续验证 |
| janitor（stale heartbeat） | 只处理**本窗口**拥有的陈旧记录，或其他窗口进程**可证明已死亡**的记录；另一个存活窗口的记录不动；窗口存活状态未知时不做任何事 |
| dormant 记录收养 | 只收养本窗口自己的 dormant/exited 记录，或其他窗口进程**可证明已死亡**的记录；绝不在另一个存活窗口 reload 期间抢走它的实例（最多造成启动/回收抖动，不会产生未验证 kill） |

reaper 之所以存在，是因为 VS Code 没有暴露"窗口正在关闭"事件，而扩展又不能在 extension-host reload 时停止 host。它只对创建时间仍匹配的 `dormant` 记录动作，所以 PID 复用或已被收养的实例都是安全的；2026-12-08 硬化进一步要求**可执行文件路径也必须匹配**，缺少创建时间的记录不再被跳过验证直接杀掉，而是忘记记录、不杀进程。

### 6.6 2026-12-08 生命周期与安全硬化（PR 复核驱动）

独立复核 PR #13 / #14 确认并修复了以下缺陷；它们都不改变产品边界，但改变了失败时的行为，属于 0.4.0 收尾的一部分：

| 缺陷 | 修复 |
|---|---|
| `skillStudio.dshChat.autoStartCommand` 可被 workspace settings 覆盖，且没有 workspace trust 门禁：克隆仓库可令扩展用用户权限启动工作区里的可执行文件 | 设置改为 `scope: "machine"`；新增纯函数 `resolveAutoStartCommand`，Restricted Mode（`workspace.isTrusted !== true`）下拒绝启动并给出可操作错误；manifest 检查断言 machine scope |
| 三条清理路径只凭记录里的 PID 就 `taskkill`（PID 复用可杀掉无关进程，包括用户自己启动的 DSH） | 单一 `stopVerified`/`decideStop` 策略 + 单一 `killProcessTree` 调用点；只有 `verified` 才 kill，`gone` 只清理，`mismatch`/`unknown` 不杀并标记 stale；`reap-instance.ps1` 同步要求创建时间与可执行文件路径；单测覆盖 recycled PID / 探测失败 / 文件不匹配 |
| stale-heartbeat janitor 与 dormant 收养跨窗口，可能杀掉/抢走另一个存活窗口的实例 | `janitorDecision` / `canAdopt` / `chooseRestorable` 改为窗口感知：只处理本窗口或可证明已死窗口的记录，存活/未知一律跳过 |
| extension-host reload 后不再探测 DSH 兼容性，主题同步被误报 inactive 且不再推送 | restore 路径调用 `ensureRestoredCompatibility`（重验记录中的 `dshVersion` 或探测一次），fresh start 也会在 compat 未知时重新探测 |
| 禁用主题同步不撤销已应用调色板（clear 消息类型不一致且没有发送方） | 见 §3.3：统一 `skill-studio/theme-clear`、host 发送、shell 中继、companion 清理，测试双向断言 |
| Web 入口缺少 `skillStudio.restoreDshChat` 注册；diagnostics 丢弃 companion 的 dropped/refused 状态 | Web entry 补齐 fail-closed 注册；diagnostics 合并完整 bridge state（dropped/refused/ok/clearError/typography/…） |

明确未在本轮修复、仍记录为限制的项：非 Windows 平台的生命周期未实现也未用 manifest `os` 限制；virtual workspace 的 cwd 回退到 home；token allow-list 的 `--dsw-menu-surface-fill` 前缀例外；payload builder 在 host 与 shell 各有一份（诊断用镜像）。这些是后续清理项，不是本轮验收条件。

整合复核又发现并修复了三个更细的缺陷（`a3fc876`），因为它们让上面的声明在端到端路径上不成立：

| 缺陷 | 修复 |
|---|---|
| shell 把 companion 的 `skill-studio/theme-state` 中继给 host 时用 `{ type: "theme-state", ...message }`，spread 把 `type` 覆盖回 companion 的值，host 永远进入 unknown-message 分支 → `themeState`/`themeDropped`/`themeRefused`/`themeFrameError` 诊断实际是死的 | 改为 `{ ...message, type: "theme-state" }`；测试从" grep 源码"改为在 fake DOM 中执行 shell 脚本的行为测试，证明 companion 状态被中继为 host 协议类型且字段完整 |
| `stopOwnHost()` 在 `stopVerified` 返回 `kill` 但 `waitForGone` 未证明消失（`cleaned:false`）时仍删除记录与 SecretStorage → 仍存活的进程失去唯一可再验证/再停止的身份记录（orphan） | 新增 `recordSafeToForget` 策略：只有 live child handle 被停止，或 `stop.cleaned === true` 时才忘记记录；未证明的 kill 保留记录并记录 `dshChat.instance.stop.unproven` |
| `probeWindowsProcess` 把 exec 错误/超时/空输出折叠成 `null`，`probeRecordIdentity` 会把 `null` 当 GONE → 一次瞬时 PowerShell 失败就清理掉存活实例的记录/secret | 新增 `PROBE_FAILED` 哨兵：MISSING 与探测失败区分开；探测失败映射 `UNKNOWN`/`probe-error`，既不 kill 也不 cleanup |
| `if (!force || true)` 死条件让 `force` 无效 | 移除死条件，明确 `force` 只绕过 in-memory adapter 复用；恢复（restore）始终先于 fresh start 尝试 |
| reaper 20 s 宽限期短于真实慢速 reload：在并发负载下 extension-host reload 花了 ~55 s，reaper 先杀掉实例，新 host 只能启动新实例，DSH session 丢失 | 宽限期统一为 `REAPER_GRACE_SECONDS = 120`（`view.js` 与 `reap-instance.ps1` 共用同一常量断言）；窗口真正关闭时清理最多延后约 2 分钟，reload/收养在窗口内仍会取消 reaper。取舍已写入代码注释与本节 |

因此 §6.4 / §3.3 / §9.1 中"verified stop / theme clear / 完整 diagnostics"的声明在最终 head 上是有代码与测试支撑的；GUI 端到端证据见 §9.3。

### 6.5 Companion 自动部署与兼容性

启动实例时会（a）把 `index.js`、`client.js`、`package.json` 从 VSIX 复制到 `<instance>/companion/`，（b）若 companion 版本与扩展版本不同则 fail closed，（c）写入该实例的 `cordis.patch.yml`（一行 `- insert:`，带 per-instance nonce），（d）用 `--patch` 传入。不会安装任何东西到 DSH profile；用户的 DSH 不被触碰。安装的 DSH 版本会探测一次（通过文档化的 launcher 形状执行 `dsh --version`），并与支持的 `0.2.2` 系列比较；不匹配时主题同步报告为不支持，而不是应用可能错误的 payload。

---

## 7. 统一入口与右侧面板最终布局（2026-12-08 UI 收敛轮）

本轮修复两个 UI 缺口：DSH 右侧面板外壳冗余（Issue #16）与 Markdown 预览交互（Issue #15）。设计归档在 PR #17；本节是**最终架构**的 POC 级权威记录。实现落在 `vscode-extension/**`（本轮 Draft PR 见 §11），验收标准见 §7.5，真实 GUI 证据位置见 §9.3。

### 7.1 DSH 右侧面板：最终信息架构

DSH Chat 位于 **Secondary Side Bar**（container `skillStudioDshChat`），与原生 Chat 共享同一右侧空间，因此两者不会各占一个右侧面板。打开路径仍是 `SKILL Studio: Open DSH Chat`（`Ctrl+Alt+D` / `Cmd+Alt+D`）与 `Restore DSH Chat`；`Open DSH Chat` 会先 `workbench.action.focusAuxiliaryBar` 再 reveal view，因为只 focus container 时如果辅助栏是隐藏的，侧栏仍会保持折叠。**已知限制（沿用 0.4.0）**：VS Code 1.149 没有公开的"reveal 我贡献的 View 容器"API（公开面只有 `WebviewView.show()`，它要求 View 已被 resolve），因此扩展在 View 尚未创建时只能使用 `workbench.action.focusAuxiliaryBar` / `workbench.view.extension.<id>` 这两个未文档化的命令 id；它们只用于显示扩展自己的 View，不读写其他扩展或 VS Code 核心状态。若 VS Code 后续提供公开 reveal API，应替换掉这两个调用。

1. **DSH 是面板主界面。** 连接成功后，真实 DSH iframe 占满 Webview 的整个可用内容区域，不再保留扩展自己的内部标题栏或状态栏。
2. **删除 Webview shell 顶部连接状态条**：没有连接状态圆点、没有连接文字。
3. **删除 shell 内三个常驻图标**：不再有 Reconnect、Open Browser、Diagnostics 按钮。
4. **状态只在 DSH 内容区按需出现**（位于 Chat 将要占用的同一区域，不新增固定高度）：
   - connecting / starting：spinner + 一句简短说明；
   - connected：覆盖层隐藏，真实 DSH iframe 填满整个 Webview 内容区；
   - error / disconnected：同一区域展示原因与 Retry；不出现空白面板，也不出现第二个状态容器。
5. **重复的 `view/title` 贡献全部删除**：`package.json` 不再为 `skillStudio.dshChat` 贡献 Reconnect DSH Chat、Open DSH in Browser、DSH Chat Diagnostics 三个文字按钮。VS Code 自己的 View Title 只作为标准视图 chrome 保留。
6. **运维能力保留但不占空间**：Open / Restore / Reconnect / Restart / Start / Stop / Open in Browser / Diagnostics / Theme 相关命令仍可从 Command Palette 调用；`Ctrl+Alt+D` / `Cmd+Alt+D` 仍可打开 DSH Chat；错误态只保留与恢复直接相关的 Retry。
7. **DSH 原生控件不重新实现**：Session 列表与切换、Chat / Trajectory 导航、模型/权限选择、工具调用与审批卡都在 DSH iframe 内，属于真实 DSH Web UI，不是扩展 shell。扩展不复制、不裁剪、**不向 DSH iframe 注入 DOM/CSS**。Issue #16 已明确截图中的 Session 标题与 Chat/Trajectory 导航属于 iframe 内部；若 DSH 之后提供正式的 compact / embedded 模式，另案评估，本轮的结论是**不使用** DOM 注入或 CSS 覆盖强行删除 DSH 原生导航。

| 区域 | 状态 | 内容 | 归属 |
|---|---|---|---|
| Webview 内容区 | connecting / starting | spinner + 简短说明，覆盖在 Chat 将要占用的同一区域 | 扩展 shell |
| Webview 内容区 | connected | 真实 DSH iframe，宽高 100%，无任何 shell 元素遮挡 | DSH Web UI |
| Webview 内容区 | error / disconnected | 错误原因 + Retry，同一区域按需出现 | 扩展 shell |
| VS Code View Title | 所有状态 | VS Code 标准视图 chrome，无扩展命令按钮 | VS Code |
| Command Palette | 所有状态 | Open / Restore / Reconnect / Restart / Start / Stop / Open in Browser / Diagnostics / Theme | 扩展 |

实现约束：连接状态只允许存在于 `<main>` 内容区里的**唯一**覆盖层；Webview 文档中不存在 `<header>`、`#dot`、`#label`、`#retry`、`#browser`、`#diagnostics` 节点；shell 不再向 host 发送 open-browser / diagnostics 消息（这两个能力只剩命令面板入口）。

### 7.2 Webview 文档留白：平台事实与约 40 px 回收

**平台事实（VS Code `1.149.0`，已核对）。** VS Code 的 Webview 宿主文档会在任何扩展 HTML 之前注入自己的默认样式：一个 `id="_defaultStyles"` 的 `<style>`，内容形如：

```css
@layer vscode-default {
  /* … */
  body {
    /* … */
    margin: 0;
    padding: 0 20px;
  }
  /* … */
}
```

来源文件：`<VS Code 安装目录>/resources/app/out/vs/workbench/contrib/webview/browser/pre/index.html`（本机为 `%LOCALAPPDATA%\Programs\Microsoft VS Code\fd90a6deb0\resources\app\out\vs\workbench\contrib\webview\browser\pre\index.html`）。

**影响。** 这 20 px 左右内边距作用到 shell 的 `body` 上，使 iframe 的可用宽度损失约 40 px（两侧各 20 px）。0.4.0 基线实测 600/400/300 px 的侧栏拖动宽度对应 frame 宽度 558/358/258 px（差值为 42 px，见 §5 与 §9.2 #14）。

**修复（受支持的 CSS，不注入、不 Patch）。** shell 在自己的样式里对 `html, body` 显式设置 `padding: 0`（同时保留 `margin: 0`、`height: 100%`、`overflow: hidden`）。依据 CSS Cascade Layers：**未分层（unlayered）的作者样式优先于任何 `@layer` 内的样式**，因此不需要 `!important`，也不需要覆盖或删除 VS Code 的默认样式；`#_defaultStyles` 中的其余默认样式（字体、颜色、滚动条等）仍然生效。iframe 使用 `width: 100%`、`height: 100%`、`border: 0`，状态覆盖层用 `position: absolute; inset: 0` 叠在同一内容区，因此 connecting / connected / error 之间没有布局跳动。

本轮 before/after 实测（真实 Windows VS Code Desktop 1.149.0，Secondary Side Bar sash 拖动到目标宽度；证据见 §9.3 与 `docs/evidence/vscode/ui-round/`）：

| 侧栏目标宽度 | Before：0.4.0 基线 iframe 宽度 | After：本轮 iframe 宽度 | 横向滚动 | composer 位置 | 证据 |
|---|---|---|---|---|---|
| 300 px | 258 px（宽度损失 42 px） | **298 px**（损失 2 px） | 无（`scrollWidth === clientWidth`） | 会话态贴底可用；空会话 hero 居中属 DSH 原生布局 | `before/05-before-narrow-300.png`、`after/07-after-narrow-300.png`、`after/narrow.json` |
| 400 px | 358 px（损失 42 px） | **398 px**（损失 2 px） | 无 | 同上 | `before/04-before-narrow-400.png`、`after/06-after-narrow-400.png`、`after/narrow.json` |
| 600 px | 558 px（损失 42 px） | **598 px**（损失 2 px） | 无 | 同上 | `before/03-before-narrow-600.png`、`after/05-after-narrow-600.png`、`after/narrow.json` |

高度：阻尼前 Webview shell 的 26 px header 占用了内容区高度；本轮 header 不存在，600/400/300 三个宽度下 DSH frame 的 `innerHeight` 均等于 Webview 内容区高度（容差 2 px，实测差值来自宿主 chrome）。判定口径：`iframe` 宽度必须等于 Webview 内容区宽度（不再有 shell 级 padding 或状态栏占位），且 `document.documentElement.scrollWidth <= clientWidth`、DSH 页面本身无横向滚动条。残留的 2 px 已定位为 VS Code 默认 Modern UI floating-card 模式下 Secondary Side Bar 自身的 1 px 左右边框（`box-sizing: border-box`），不是扩展样式，扩展无法在不 Patch 宿主的情况下消除；因此验收容差为 ≤3 px。

### 7.3 Markdown Preview：源码优先、按需使用 VS Code 原生预览

产品决策（Issue #15）：

- **源码优先**：打开 Markdown / SKILL / Reference 等文件时默认进入 VS Code 原生 Text Editor，不自动打开预览、不自动新建 Editor Group。
- **按需预览**：只在支持预览的资源上提供 VS Code 原生风格的 Preview 操作；不支持预览的文件不显示无效入口。
- **原生布局**：编辑器右上角按钮执行的原生命令是 `markdown.showPreviewToSide`（并排打开）；Alt 备用操作是 `markdown.showPreview`（在当前 Editor Group 内打开）。命令面板同时提供 `Markdown: Open Preview` 与 `Markdown: Open Preview to the Side`。标签、Editor Group、分栏与布局全部交给 VS Code。
- **原生编辑器切换**：用户通过 VS Code 的 `View: Reopen Editor With...` 回到 Text Editor，或选择当前资源已注册的其他编辑器（包括 Markdown Preview）。
- **只用内置 Markdown 扩展**：产品风格只通过 `contributes.markdown.previewStyles` 扩展；不自建 Markdown Parser / Renderer，不建第二个 Webview 预览，不增加第三栏，不自动打开预览，不修改内置 Markdown 扩展。
- **数据边界**：源码 / VS Code `TextDocument` 是唯一事实来源；预览默认只读。未保存 buffer 刷新、编辑器组与标签同步、关闭后再打开、以及外部变更等生命周期由 VS Code 负责。

**已验证的原生贡献契约（VS Code `1.149.0`）。** 证据：`<VS Code 安装目录>/resources/app/extensions/markdown-language-features/package.json`（本机 `%LOCALAPPDATA%\Programs\Microsoft VS Code\fd90a6deb0\resources\app\extensions\markdown-language-features\package.json`）。

| 项目 | 原生契约 |
|---|---|
| 命令 | `markdown.showPreviewToSide`，category `Markdown`，标题资源键 `%markdown.previewSide.title%` → **Open Preview to the Side**，图标 `$(open-preview)` |
| 菜单 | `contributes.menus["editor/title"]`，`group: "navigation@1"`，`alt: "markdown.showPreview"`（**Open Preview**） |
| 启用条件 | 见下方 `when` 子句 |
| 语言 id | 内置 `markdown-basics` 贡献 `markdown`；内置 `prompt-basics` 贡献 `prompt`、`instructions`、`chatagent`、`skill`（`skill` 由文件名 `SKILL.md` 匹配），因此 `SKILL.md` 开箱即获得原生预览入口，本扩展无需自建语言贡献 |
| Reopen Editor With | 内置 `vscode.markdown.preview.editor`（displayName **Markdown Preview**，`priority.textEditor: "option"`）参与 `View: Reopen Editor With...`；`markdown.reopenAsSource` 可回到源码 |
| 产品样式 | 仅 `contributes.markdown.previewStyles: ["./themes/skill-studio-markdown-preview.css"]` |
| 布局与生命周期所有权 | Editor Group、标签、分栏、关闭/恢复、未保存 buffer 刷新、异步渲染过期丢弃全部由 VS Code / 内置扩展负责；本扩展不注册监听器、不维护第二份数据 |

`contributes.menus["editor/title"]` 的原生 `when` 子句（逐字引用，作为本轮验收依据）：

```text
editorLangId =~ /^(markdown|prompt|instructions|chatagent|skill)$/ && !notebookEditorFocused && !hasCustomMarkdownPreview
```

> 与 PR #17 F03 §F03.04 的措辞差异：F03.04 用产品语言写"普通点击打开预览、备用操作（Alt / Preview to Side）并排打开"，而 VS Code 1.149.0 的实际贡献是**编辑器右上角按钮主操作 = `markdown.showPreviewToSide`（并排）、`alt` = `markdown.showPreview`（当前 Editor Group 内打开）**。本文以实测原生契约为准；F03.04 的措辞可在后续评审中统一，不影响"源码优先、按需预览、布局交给 VS Code"的产品结论。

由此推出的验收事实：

- `SKILL.md`（语言 id `skill`）与 `Reference.md` / 其他 `.md`（语言 id `markdown`）都会出现原生 Preview 入口；`procedure.py` 等非 Markdown 文件不匹配该条件，**不会**出现预览入口。
- 本扩展不贡献任何自己的 markdown 预览命令、`editor/title` 动作或第二预览 Webview；manifest 检查会阻止这类重复（§9.1）。
- `hasCustomMarkdownPreview` 条件意味着如果将来出现用户安装的 Markdown 自定义预览编辑器，原生入口会按 VS Code 规则隐藏，扩展不与之竞争。
- 本轮 Markdown 侧的主要交付是**验收覆盖与回归验证**，不是新增预览产品代码；`contributes.markdown.previewStyles` 在 0.4.0 manifest 中已经存在，本轮保持不变。

| 非目标 | 原因 |
|---|---|
| 自制 Markdown Parser / Renderer | 原生预览已覆盖；自制会引入第二真源 |
| 第二个 Webview 预览 / 第三栏 / 强制双栏 | VS Code 负责 Editor Group 与布局；Issue #15 明确禁止 |
| 自动打开预览 | 违背"源码优先" |
| 修改内置 Markdown 扩展或复制其贡献 | 只消费公开贡献点 |
| 本轮注册领域 Custom Editor（SKILL 结构预览等） | 按 Issue #15 属于后续试点，不在本轮范围 |

### 7.4 原生 Chat 可见性：平台限制与用户指引

目标布局是：**DSH Chat 默认显示，官方 Copilot Chat 不与其重复占据右侧空间。** VS Code `1.149.0` 中可用的候选机制及结论（机制名与枚举已在安装的 VS Code 资源中核对：`views` 扩展点 schema 位于 `workbench.desktop.main.js`，`workbench.secondarySideBar.defaultVisibility` 的配置 schema 同文件）：

| 机制 | 能否隐藏官方 Chat | 结论 |
|---|---|---|
| `contributes.views[].visibility` | **否**。它只作用于扩展**自己贡献**的 View；schema enum 为 `visible` / `hidden` / `collapsed`（默认 `visible`） | 采用：只用于 `skillStudio.dshChat` 自己的初始可见性，合理值为 `visible`（即默认值；是否显式声明不影响结果） |
| `workbench.secondarySideBar.defaultVisibility` | **否**。schema enum 为 `hidden` / `visibleInWorkspace` / `visible` / `maximizedInWorkspace` / `maximized`（默认 `visibleInWorkspace`），控制整个 Secondary Side Bar，会连 DSH Chat 一起隐藏 | 否决 |
| `chat.disableAIFeatures` | **否**。它禁用更大范围的 AI 功能，不是单 View 布局控制 | 否决 |
| 公开 API / 扩展贡献点隐藏其他扩展的单个 View | VS Code `1.149.0` 未提供 | 记录限制；不 Patch Workbench、不调用未公开内部命令 |

**受支持的用户指引（一次性，VS Code 负责持久化）：** 用户在官方 Chat 的 View 菜单中隐藏该 View 一次即可；VS Code 会记住每个 workspace / profile 的布局，之后 DSH Chat 不再与官方 Chat 重复占据右侧空间。DSH Chat 是扩展自己的 View，扩展通过 `contributes.views[].visibility`（或 schema 默认值）声明合理的初始可见状态，不会隐藏、禁用或修改其他扩展，也不会禁用 Copilot 的其余功能。不使用 Workbench Patch、不修改其他扩展、不注入 CSS/JS 到 Workbench。

干净 Profile 首次显示行为（2026-12-08 真实 GUI）：在本轮新建的隔离 `--user-data-dir` / `--extensions-dir`（无任何既有布局状态）中启动 VS Code Desktop 1.149.0，安装本轮 VSIX 后，Secondary Side Bar 的可见性完全遵循 VS Code 默认策略（`workbench.secondarySideBar.defaultVisibility` 默认 `visibleInWorkspace`）；扩展**不会**在激活时自动 focus 或展开 DSH View，也不会隐藏/移动原生 Chat。DSH Chat View 在用户执行 `SKILL Studio: Open DSH Chat`（或 `Ctrl+Alt+D`）首次显示；View 自身按 `contributes.views` 默认 `visible` 注册（未声明 `visibility`，因此不覆盖用户后续布局）。证据：`docs/evidence/vscode/ui-round/after/01-after-chat-connected.png` 与 `after/preflight.json`（扩展启动前的工作区/布局状态）、`after/results.json` 的 layout / panelGeometry 检查。**结论：不宣称"官方 Chat 自动隐藏"；这是用户一次性布局选择（§7.4 指引）。**

与入口相关的另一条已核实限制：**原生 Chat 的标题栏 / Activity Bar 入口不能被合法重绑。** VS Code 1.149 没有公开 API（`vscode.d.ts` 里没有对应成员；`titleBar` 菜单 id 位于 `contribTitleBar` proposal 之后）。因此不 monkey patch、不调用内部命令、不改 Workbench；DSH Chat 是工作区使用的一等入口，原生 Chat 保持原样。

### 7.5 本轮验收标准（可测量）

以下清单把 Issue #16 / Issue #15 的验收条件落到可执行的判定。Before = 0.4.0 基线；After = 本轮；最终结果与证据见 §9.3。

**DSH 右侧面板（Issue #16）**

| ID | 验收项 | 判定（可测量 / 可复现） |
|---|---|---|
| D1 | 连接成功时 DSH iframe 占据整个 Webview 内容区，无重复内部状态栏 | `iframe.getBoundingClientRect()` 的宽高等于 Webview 内容区宽高；DOM 中不存在 `<header>` |
| D2 | shell 不再展示常驻 Reconnect / Browser / Diagnostics 图标 | Webview DOM 中不存在 `#retry`（常驻态）、`#dot`、`#label`、`#browser`、`#diagnostics` |
| D3 | DSH Chat 的 VS Code View Title 不再展示重复的三个文字操作 | `package.json` 中没有指向 `view == skillStudio.dshChat` 的 `contributes.menus["view/title"]` 条目；截图中 View Title 只剩 VS Code 标准 chrome |
| D4 | Connecting / Error 只在内容区按需展示；失败时可 Retry | connecting 时只有 spinner + 短文案；error 时同一区域出现原因 + Retry；不存在固定高度状态栏或第二个状态容器，也不存在空白面板 |
| D5 | 诊断、浏览器打开、重连、启动/停止仍可从 Command Palette 执行 | Command Palette 可执行 `skillStudio.openDshChat` / `restoreDshChat` / `reconnectDshChat` / `restartDsh` / `startDsh` / `stopDsh` / `openDshChatInBrowser` / `dshChatDiagnostics`；`Ctrl+Alt+D` 仍打开 DSH Chat |
| D6 | DSH 原生 Session、流式回复、工具调用、审批卡、模型/权限选择正常 | 真实 Agent 轮次回归（同 §9.2 #15 口径），iframe 内控件可操作 |
| D7 | 300 / 400 / 600 px 下不溢出，DSH 获得最大可用宽高 | `document.documentElement.scrollWidth <= clientWidth` 且 DSH 页面无横向滚动；composer 在每个宽度贴底可见，发送/模型/权限控件可用 |
| D8 | 自动连接、Host 复用、owned-host 生命周期、Adapter 安全边界、主题同步回归通过 | 主题/adapter/session/kill-restart/两窗口隔离 PASS；**extension-host reload 恢复为 OPEN（§9.4 #1）**；不得把 D8 标为整体 PASS |
| D9 | 新 Profile / 新 Workspace 中 DSH View 首次显示行为经过真实 VS Code Desktop 验证 | 隔离 Profile 首次启动：不自动 focus/展开 DSH View、不隐藏原生 Chat；执行 Open DSH Chat 后 View 显示（证据 `after/preflight.json`、`after/01-after-chat-connected.png`） |
| D10 | 官方 Chat 默认隐藏能力有明确结论；不支持时记录限制与一次性手动布局步骤 | 本节 §7.4 的结论 + 用户指引；不得使用 Workbench Patch、未公开内部命令或禁用全部 Copilot |
| D11 | 不修改 DSH 上游，不把外壳简化误报为 DSH Web UI 本身的改造 | 变更集不包含 DSH 文件；文档与 PR 描述按此口径 |

**Markdown Preview（Issue #15）**

| ID | 验收项 | 判定（可测量 / 可复现） |
|---|---|---|
| P1 | 打开 Markdown / SKILL 文件时默认是 Text Editor，不自动切换预览 | `activeEditor` 为原生 text editor；打开后不存在自动创建的 preview tab / 第二个 Editor Group |
| P2 | 支持预览的文件在编辑器右上角显示 Preview 操作 | `editorLangId == markdown` 或 `skill` 时 `markdown.showPreviewToSide` 出现在 `editor/title`（`group: navigation@1`） |
| P3 | 不支持的文件不显示无效入口 | 如 `procedure.py`（`editorLangId == python`）时 `when` 条件不匹配，`editor/title` 无预览按钮 |
| P4 | 点击 Preview 打开 VS Code 官方 Markdown Preview | `activeWebviewPanelId == 'markdown.preview'` 或 `activeCustomEditorId == 'vscode.markdown.preview.editor'` |
| P5 | 适用时支持 Preview to Side；VS Code 自己管理编辑器组和布局 | 编辑器按钮 / `Markdown: Open Preview to the Side` 并排打开；Alt / `Markdown: Open Preview` 在当前组打开；不出现第三栏，不强制双栏 |
| P6 | 用户可以通过 Reopen Editor With 回到 Text Editor，或选择已注册的领域 Custom Editor | `View: Reopen Editor With...` 中可选 Text Editor 与 Markdown Preview |
| P7 | Markdown 样式跟随 VS Code 主题；不引入自制 Markdown 渲染器 | 主题下预览样式生效；`contributes.markdown.previewStyles` 只含 `themes/skill-studio-markdown-preview.css`；代码中无 Markdown 解析器 |
| P8 | 预览正确反映未保存内容；快速连续编辑不会显示过期结果 | 修改未保存的 Markdown 后预览更新，无旧内容残留（由内置预览的 TextDocument 同步实现） |
| P9 | 预览关闭/切换后正确释放监听器、Webview 和临时资源 | 关闭预览/切换文件后无残留预览 Webview；DSH Chat 与 Workspace 不受影响 |
| P10 | 不强制双栏、不出现第三栏、不影响 DSH Chat / Workspace | 布局截图 + Editor Group 数量检查 |
| P11 | SKILL 结构预览试点完成真实验收后才推广到其他资源类型 | 本轮不做；按 Issue #15 作为后续轮试点，不在本轮冒充已实现 |

### 7.6 与既有集成契约的关系

外壳精简与预览整改**不改变** §1–§6 的契约：恢复并复用本窗口自己的 DSH 实例、只停止扩展自己启动且身份已验证的 host、Loopback Adapter 的本地绑定与认证边界、HTTP / WebSocket 转发、主题同步（官方 theme service，45 token / 0 dropped）、Session 恢复、Webview 生命周期释放、per-window 隔离与 reaper 全部保持。变化只是入口位置：运维命令从 View Title 移到 Command Palette，命令 id 与实现不变；预览从"扩展自己实现"改为"只消费 VS Code 原生能力"。

---

## 8. 刻意未做的事

- **没有 IDE bridge**：在 DSH 内点击文件不会打开 VS Code 编辑器。这是下一阶段的设计工作，见 [`vscode-ide-bridge.md`](./vscode-ide-bridge.md)（`docs/poc/vscode-ide-bridge.md`，**design only**，本轮未实现、未获实现授权，实施前仍需 IR → SR 追踪与设计评审）。
- **没有 DSH 上游改动，也没有 profile 写入**：只有 per-process 覆盖层。
- **没有 CA Mode 工作，不支持 WSL / Remote / vscode.dev**：Web 入口会说明它没有 Node runtime。
- **没有 Marketplace 发布。**
- **本轮不隐藏或禁用官方 Chat**：只记录 §7.4 的平台限制并给出用户一次性布局指引；不 Patch Workbench、不调用未公开内部命令、不对其他扩展的 View 做手脚。
- **本轮不自制预览实现**：不写 Markdown 解析器/渲染器，不建第二个 Webview 预览，不增加第三栏，不注册领域 Custom Editor（SKILL 结构预览等按 Issue #15 属于后续试点）。
- **本轮验收仍以 Windows 为准**：身份探测与 reaper 是 Windows 专属实现并有文档记录（扩展在其他平台仍可加载，janitor 在激活时运行）。

---

## 9. 验证

### 9.1 自动化

| 套件 | 命令 | 结果（0.4.0 基线） |
|---|---|---|
| Transport（launch handshake、adapter HTTP/WS、访问边界、shell CSP） | `npm run test:unit` → `test/unit/run.cjs` | 13/13 |
| Appearance、payload、launcher、实例身份/注册表、verified-stop、janitor/adoption、主题 clear、资产、companion、reaper | `npm run test:unit` → `test/unit/appearance.cjs` | 32/32（基线）→ **50/50（本轮硬化后）** |
| Manifest / assets / bundle contract / no-injection guard | `npm run check` | PASS |
| Desktop extension host（VS Code 1.149，隔离实例） | `npm run test:desktop` | 基线 8/8；本轮由 Draft PR 的 CI 在 Ubuntu + xvfb 上重跑（结果见 PR checks） |
| Web extension host（vscode-test-web + Chromium） | `npm run test:web` | 本轮由 Draft PR 的 CI 重跑（结果见 PR checks） |
| VSIX | `npm run package:vsix` | 本轮 `skill-studio-0.4.0.vsix`，31 files（两个入口、两个主题、icon theme、preview CSS、companion 4 文件、reaper） |

Windows 专属 launcher 路径在 POSIX CI 上通过显式平台参数进行单元测试 —— 上一轮红 CI 暴露的回归（POSIX runner 把 `C:\…` 当成 POSIX 路径解析）现在已被覆盖。

本轮新增/更新的断言（外壳无 header、唯一内容区状态层、`html, body` 内边距归零、无 `view/title` 重复操作、无 `editor/title` 重复预览动作、命令仍在 manifest 中）由 `test/unit/**` 与 `scripts/check-manifest.mjs` 覆盖；真实 GUI 侧由 `test/gui/acceptance.cjs` 的 shell / preview / 布局 / 会话态 composer / 状态层检查覆盖（§9.3）。本轮最终构建的命令与结果：`npm run build` PASS；`npm run check` PASS；`npm run test:unit` → `run.cjs 13/13` + `appearance.cjs 51/51`（2/2 suites）。

### 9.2 真实 Windows GUI 验收（0.4.0 基线）

Driver：`vscode-extension/test/gui/acceptance.cjs`（Command Palette 按键、settings 文件、一次真实 sash 拖动；断言读取运行中的 DSH document 与扩展自己的 output channel）。证据在 [`docs/evidence/vscode/`](../evidence/vscode/)：截图、数值状态、transcript、adapter 边界 JSON、`results.json`（37 项检查；首轮 35/37，两处 driver 问题修复后重跑补足，`reruns` 与 `first_run_failures` 都保留可见）与 `pixels.json`。

首次完整运行有两个失败来自 driver 而非产品：一次 shell 包裹的 `code --new-window` 只开了一个窗口；最后一步在 reveal Chat 之前就做了布局断言。两处都已修复并重跑；重跑记录在 `results.json` 的 `reruns` 中，首轮失败保留在 `first_run_failures` 里可见。

| # | 检查 | 结果 |
|---|---|---|
| 1 | 一个 VSIX 安装完整的 SKILL Studio 表面（0.4.0） | PASS |
| 2 | 安装后的 manifest 中没有已退役的 adoption 设置 | PASS |
| 3 | 用户自己的 DSH Desktop 在一切开始前已在运行 | PASS |
| 4 | SKILL Studio Light 绘制真实 workbench | PASS |
| 5 | DSH Chat 在右侧 Secondary Side Bar 中以 loopback frame 打开 | PASS |
| 6 | 受管实例被拥有、隔离并记录身份 | PASS |
| 7 | 部署的 companion 通过官方主题服务生效（45 token，0 dropped） | PASS |
| 8 | 浅色调色板经 `ctx.theme` 到达 DSH | PASS |
| 9 | UI/代码字体来自不同来源且都跟随 VS Code | PASS |
| 10 | menu/bubble/code block 被主题化（不只是画布） | PASS |
| 11 | 暗色切换实时生效，无 reload（`timeOrigin` 未变） | PASS |
| 12 | High Contrast：`#000000`/`#ffffff`/`#6fc3df` | PASS |
| 13 | `editor.fontSize` 实时更新代码字体，UI 文本不受影响 | PASS |
| 14 | 600/400/300 px 下真实重排，无溢出，composer 可用 | PASS |
| 15 | 真实 DSH agent 在侧栏作答（`Completed`，assistant 节点为期望代码） | PASS |
| 16 | Chat 关闭/重开保留 session 并复用实例 | PASS |
| 17 | 用户启动的 DSH Web 未被采用且继续运行 | PASS |
| 18 | adapter 拒绝未认证/跨源调用；status 不泄露凭据 | PASS |
| 19 | 被杀掉的实例被新的 owned 实例替换 | PASS |
| 20 | 两个窗口启动两个实例（不同 home/端口）；关闭一个不影响另一个 | PASS |
| 21 | extension-host reload 恢复同一个实例 | PASS |
| 22 | 最终布局：Explorer + editor + DSH Chat，没有第二个 chat pane | PASS |
| 23 | 对恢复后的实例执行 `Stop` 会停止已验证进程（PID 消失、记录移除），重开启动新实例 | PASS |

最终构建 smoke：在加入 fail-closed 主题门禁与 verified-stop 路径后，重新安装提交的 VSIX 并在真实 GUI 复查 Chat —— 官方桥接生效（`official-override-tokens`，45 token，0 dropped，schema 1.0，`themeKind: light`，revision 9）、浅色调色板经 `ctx.theme` 生效、上述 verified stop/restart 路径通过。记录：[`smoke-final.json`](../evidence/vscode/smoke-final.json)。

对每张截图的像素级检查（Pillow，全图直方图）确认它们是真实渲染截图而非占位图：`02-chat-light.png` 有 89.8 % `#ffffff`（2 793 种颜色），`04-chat-dark.png` 有 65 % `#15171b`（2 940 种颜色），`06-high-contrast.png` 有 95.0 % `#000000`（1 867 种颜色），`08-real-agent-reply.png` 有 3 185 种颜色。第二个窗口的截图（`12`–`14`）为 1500×1000，使用该窗口的暗色主题。

### 9.3 2026-12-08 UI 收敛轮：before / after 与真实 GUI 验收

本轮真实 Windows GUI 验收的专用证据根目录为 [`docs/evidence/vscode/ui-round/`](../evidence/vscode/ui-round/)：

```text
docs/evidence/vscode/ui-round/
├── before/    # 0.4.0 基线：26 px shell Header、重复 view/title 操作、默认 20 px 内边距
├── after/     # 本轮：无 shell Header、iframe 满幅、状态只在内容区、原生预览流程
│   └── productization/  # 安装 / 升级 / 卸载 / 失败恢复
```

**证据口径（重要）**
- `before/01-before-chat-connected.png` 是本轮现场采集的 0.4.0 基线；`02`–`04` 宽度截图来自同一基线提交（`66508db`）在 2026-12-08 的真实 GUI run，`before/README.md` 记录逐文件来源。所有 PNG 均用 Pillow 校验为非空真实渲染。
- UI 视觉/交互证据（宽度、无 Header、原生预览流程）在 commit `8791393` + 最终构建上采集；stop/diagnostics 等生命周期证据在最终构建（`b2af9e8`）上采集；`after/README.md` 记录每个文件对应构建与重跑记录。
- 首轮 GUI run 有 11 项失败来自 **driver** 而非产品：shell 位于 Webview 嵌套 frame（CDP 需要按 execution context 取样）、第二个窗口污染后续步骤、空会话 hero 让 composer 居中、"reload" 使用了 VS Code 1.149 不存在的命令标题、`panelStates` 依赖 shell DOM 等。修复 driver 后重跑；`results.json` 同时保留首轮失败与 `reruns`，不隐藏第一轮红灯。

**before / after 数值（真实 GUI；Secondary Side Bar sash 拖动）**

| 项 | Before（0.4.0 基线） | After（本轮最终构建） | 结果 |
|---|---|---|---|
| 600 px → DSH iframe 宽度 | 558 px（损失 42 px） | **598 px**（损失 2 px） | PASS |
| 400 px → DSH iframe 宽度 | 358 px（损失 42 px） | **398 px**（损失 2 px） | PASS |
| 300 px → DSH iframe 宽度 | 258 px（损失 42 px） | **298 px**（损失 2 px） | PASS |
| DSH iframe 高度 | Webview 高度 − 26 px shell Header | **798 px = 内容区完整高度**（`frameRect` 与 `docClient` 相同） | PASS |
| Webview shell Header / 状态点 / 常驻图标 | 26 px 状态栏 + 圆点/文字 + 3 个图标 | `headers=0`、`persistentStatus=0`、唯一 overlay 且 connected 时隐藏 | PASS |
| View Title 重复操作 | 3 个扩展文字按钮（Reconnect / Open in Browser / Diagnostics）+ VS Code 标准项 | 无扩展 `view/title` 项，只剩 VS Code 标准 chrome | PASS（manifest + GUI 动作列表） |
| Webview 文档内边距 | 继承 `padding: 0 20px`（两侧丢失 40 px） | `bodyPadding`/`bodyMargin` 全为 `0px` | PASS |
| 横向滚动 | 无（基线本来就无） | 无（`scrollWidth == clientWidth`，300/400/600 全通过） | PASS |
| 会话态 composer 贴底 | 26 px Header 占高 | 600/400/300 下 composer 均为 `top 679 / bottom 715`、宽 556/356/256，紧贴内容区底部 | PASS |
| Connecting / Error / Retry | Header + overlay 两套状态 | 只有内容区唯一 overlay：connecting = spinner 覆盖整个内容区（474×798）；error = 原因 + 可见 Retry；点击 Retry 后 overlay 隐藏、真实 DSH 恢复 | PASS（`panel-states.json`） |
| Markdown 默认编辑 | Text Editor | Text Editor（1 group、0 preview、不自动打开） | PASS |
| 预览入口 / 并排 / 不重复 / 实时刷新 / 关闭恢复 / 非 Markdown 无入口 | — | 7 项全部 PASS：编辑器标题含原生 "Open Preview to the Side"；并排出现 `[Preview] SKILL.md` 第二 group；重复执行仍 1 preview/2 groups；未保存编辑实时进入预览；关闭恢复单编辑器；`.py` 无预览动作 | PASS（`rerun-markdown.json`） |
| 主题同步（light/dark/HC/font） | — | 45 tokens、0 dropped、dark 实时切换不 reload、HC `#000000/#ffffff`、`editor.fontSize` 实时映射 code 字体 | PASS |
| 真实 Agent / Session 复用 / Adapter 边界 / 外部 DSH 不被收养 / kill 后新实例 | — | 真实 `BLUE_42` 回复；Chat 关闭重开复用实例与 session；adapter 403；外部 DSH 未被收养；kill 后新 owned 实例 | PASS（首轮 full run + 本轮复跑） |
| 两个窗口隔离 | — | 两个窗口 = 两个 instanceId / 两个独立 DSH_HOME / 两个端口 / 两个 live frame；关闭窗口的清理断言见 §9.4 已知问题（部分完成） | PASS（隔离）；关闭清理为 PARTIAL |
| Extension-host reload 恢复 | 声称 PASS（旧证据） | **FAIL（本轮用正确命令复测）**：旧 "PASS" 是 artifact —— driver 使用的 `Developer: Reload Extension Host` 在 VS Code 1.149 不存在，实际未 reload；改用正确的 `Developer: Restart Extension Host` 后 restart 确实发生，但 managed DSH 实例在重启后未被收养（`restore.failed` / 启动新实例），流程见 §9.4 | **OPEN（BLOCKER for final baseline）** |
| 额外硬化（autoStartCommand machine scope、verified-stop、janitor/收养窗口隔离、theme clear、diagnostics、reaper 120s、F1–F3/F7） | — | 单测 13/13 + 51/51、manifest PASS；clean-room GUI：diagnostics `themeSync` 完整（official strategy/45/0 dropped/ok）、`theme-state` 不再 unknown、verified stop 路径为 cleanup（进程已退出）或 kill（存活时） | PASS（单测 + GUI 诊断）；reload 见上 |

**Before / After 截图索引**
- Before：`before/01-before-chat-connected.png`（基线 Header/View Title 常驻操作）、`before/02-before-narrow-300.png`、`before/03-before-narrow-400.png`、`before/04-before-narrow-600.png`。
- After 面板：`after/16-panel-600.png`、`after/16-panel-400.png`、`after/16-panel-300.png`；会话态：`after/16b-conversation-600/400/300.png`。
- After 状态层：`after/22-connecting-error-overlay.png`、`after/23-after-retry.png`。
- After 预览：`after/17-markdown-editor-only.png`、`after/18-markdown-preview-side.png`、`after/19-markdown-preview-live.png`、`after/20-markdown-preview-closed.png`、`after/21-non-markdown-no-preview.png`。
- After 其他：`after/01-workbench-light.png`、`after/04-chat-dark.png`、`after/06-high-contrast.png`、`after/12-two-windows.png`、`after/12b-after-second-window-closed.png`、`after/14-final-three-pane.png`。

§9.1 与 §9.2 的既有证据与数值对应 0.4.0 基线，保持不变；本轮不得用它们冒充 UI 收敛轮的验收结果。

### 9.4 本轮发现的未解决问题（不得在未修复前宣称 0.4.0 完成验收）

1. **Extension-host reload 恢复未真正通过（BLOCKER）**。旧验收与 PR #14 文档中的 reload PASS 不可信：driver 调用的 `Developer: Reload Extension Host` 在 VS Code 1.149 中不存在（NLS 中只有 `Restart Extension Host`），因此 extension host 从未重启，PASS 来自更早的 `instance.restored` 事件。使用正确命令后，restart 会发生，但新的 extension host 恢复时 managed DSH 实例已不可收养（`dshChat.instance.restore.failed`，随后启动新实例）。初步证据指向 managed DSH 子进程随 extension-host 终止而退出（`chat/launcher.js` 的 spawn 未 detached，也没有独立 supervisor），而设计假设它可以跨 reload 存活。修复方向（需独立验证）：把 managed host 生命周期从 extension-host 进程树中解耦（detached spawn + 文件化 log/launch-URL 采集，或独立 supervisor），并补 UI 验收。**在修复并重新验收前，不应把"extension-host reload 恢复同一实例/session"当作已交付能力。**
2. **两窗口"关闭一个只清理自己的实例"**：隔离（两个 instance/home/port）已 PASS；关闭第二个窗口后的清理断言在最终证据里是 PARTIAL（driver 未能稳定等待 reaper + registry 更新）。不影响隔离结论，但需要补一次干净的关闭验收。
3. **产品化升级演练**：同版本 `--force` 重装 + 正确 restart 的 adopted 断言受问题 1 影响；安装/退出/保留策略的结论仅在 `after/productization/README.md` 标注为 PASS/PARTIAL 的范围内成立。
4. 既有已知限制不变：非 Windows 生命周期未验证且未用 `os` 限制；virtual workspace 回退 home；token allow-list 的 `--dsw-menu-surface-fill` 例外；payload builder 双份；`view` 容器 reveal 仍依赖两个未文档化命令 id（VS Code 无公开 reveal API）。

状态口径：**两项 UI 整改（Issue #15 / #16 的界面与交互部分）已实现并通过真实 Windows GUI 验收；生命周期中的 extension-host reload 恢复仍未通过，因此 0.4.0 不能宣称"全部验收通过"，PR #13/#14 也不具备直接合入 main 的条件（另有 #13 废弃设计问题，见复核报告）。**

---

## 10. 复现

```powershell
cd vscode-extension
npm install
npm run build
npm run check
npm run test:unit
npm run test:desktop
npm run package:vsix
code --install-extension .\skill-studio-0.4.0.vsix
```

然后 `Preferences: Color Theme` → **SKILL Studio Light** / **SKILL Studio Dark**，并执行 `SKILL Studio: Open DSH Chat`（`Ctrl+Alt+D`）。扩展会为该窗口启动一个隔离的 DSH 实例、把主题 companion 部署进去，并显示真实 DSH Chat。

本轮 UI 行为自检：

1. 连接成功后 DSH iframe 直接占满右侧栏，没有 Header、圆点、连接文字或常驻图标；拖动 sash 到 300/400/600 px，确认无横向滚动且 composer 贴底。
2. 断开/失败时只在内容区出现原因与 Retry；按 Retry 恢复。其余运维操作从 Command Palette 执行。
3. 在资源管理器中打开 `examples/workspace/.agents/skills/ca-author-echo/SKILL.md`：默认 Text Editor；点击编辑器右上角 **Open Preview to the Side**（`$(open-preview)`）；编辑并保存前后预览跟随当前 buffer；`View: Reopen Editor With...` 可回到 Text Editor；关闭预览回到单编辑器。
4. 打开 `procedure.py` 确认没有 Markdown 预览入口。

## 10. 0.4.0 主题整改（品牌与语义分层，2026-12-08）

本轮不改变传输层、实例隔离与 `--patch` 加载方式，只整改 DSH Chat 的主题映射与视觉：

- **单一真源**：主题定义收敛到 `vscode-extension/dsh-companion/contract.cjs`（Brand Palette + 语义分工 +
  88 条 Token 规则 + DSH `0.2.2-rc.5` 的 155 个真实 Token allow-list）。VS Code 侧只消费由
  `scripts/build-theme.mjs` 生成的 `theme/dsh-theme-contract.cjs`，`npm run check` 在漂移时失败。
- **职责分层**：VS Code 负责基础外观（画布/面板/文字/边框/代码块背景/字体），SKILL Studio 负责品牌
  （主按钮、发送按钮、Hover/Focus、链接、选中、用户气泡、产品强调）；语义色独立保留；
  High Contrast 让位对比色。
- **修复的真实缺陷**：品牌跟随 VS Code `button.background`/`focusBorder`；发送按钮沿用 DSH info 蓝；
  工具栏/次要按钮/代码块冷蓝；`markdown-inline-code`/`markdown-placeholder` 语义映射错误；
  滚动条 Token 拼写不存在导致覆盖静默失效；深色下品牌 pair 被 DSH 自身 scheme 选中浅色槽。
- **验收**：单元 61/61、`test:web` 10 passing、`test:desktop`、真实 GUI 核心断言 29/29；
  证据在 `docs/evidence/theme/`，设计与映射在 `docs/design/02-dsh-theme-productization.md` 与
  `docs/design/03-theme-token-mapping.md`。
- **架构边界**：本轮只做视觉整改与"未来可抽离"的契约边界，不做独立插件/安装器/独立版本化（Issue #19）。

---

## 11. 变更记录

| 日期 | 作者/模型 | 章节 | 变更 | 原因 | 关联 |
|---|---|---|---|---|---|
| 2026-12-07 | sangachy（git author） | §1–§10 | 建立 0.2.0 传输层方案：Loopback Adapter、认证/Origin 翻译、Secondary Side Bar 承载真实 DSH Web UI | 先解决 Webview 无法直接认证 DSH 的传输问题 | PR #13；[`vscode-dsh-chat.md`](./vscode-dsh-chat.md) |
| 2026-12-07 | odango-chan（git author） | §1–§10 | 0.3.0 设计：单 VSIX、DSH 官方主题服务、扩展自动管理宿主（保留 user-started host 的 auto 复用路径） | 统一产品入口与外观真源 | PR #14（早期提交） |
| 2026-12-08 | sangachy（git author） | §1–§10 | 0.4.0：按窗口受管 DSH 实例、所有权验证、隔离 `DSH_HOME`、reaper、主题 companion 自动部署、fail-closed 兼容性门禁；真实 Windows GUI 验收 23 项 | 落实"用户启动的 DSH 永不被复用/停止"并形成可验收基线 | PR #14；Issue #16 背景；[`docs/evidence/vscode/`](../evidence/vscode/) |
| 2026-12-08 | DeepSeek Harness（docs-writer） | §5、§7、§8、§9.3、§11 | UI 收敛轮：删除 shell 状态 Header 与重复 `view/title` 操作，连接状态只在 DSH 内容区按需出现；`html, body { padding: 0 }` 回收约 40 px；Markdown 预览改为源码优先、只用 VS Code 原生预览并记录原生 `when` 契约；记录原生 Chat 可见性限制与用户指引；新增本轮验收标准与 before/after 证据位置 | 关闭 Issue #15 / Issue #16 的设计缺口，形成最终架构 | [Issue #15](https://github.com/odango-chan/dsh-skill-studio/issues/15)、[Issue #16](https://github.com/odango-chan/dsh-skill-studio/issues/16)；[PR #17](https://github.com/odango-chan/dsh-skill-studio/pull/17) |
| 2026-12-08 | DeepSeek Harness（hardening / integration review） | §3.3、§6.4、§6.6、§9.1、§9.3 | 生命周期与安全硬化：machine-scope + Restricted Mode 拒绝 `autoStartCommand`；verified-stop（PID+创建时间+可执行文件）与单一 kill 点；janitor/dormant 收养窗口隔离；reload 后重新校验 DSH 兼容性；theme clear、diagnostics 全量状态、Web `restoreDshChat`；进一步修复 F1 theme-state 中继、F2 未证明 stop 不丢记录、F3 probe 失败不当作 gone、F7 死条件 | PR #13/#14 独立复核发现的缺陷必须在 0.4.0 基线前收敛 | [PR #18](https://github.com/odango-chan/dsh-skill-studio/pull/18)（基于 PR #14，Draft）；Issue #15 / #16 |
