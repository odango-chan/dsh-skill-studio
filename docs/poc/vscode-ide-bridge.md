# SKILL Studio IDE Bridge — 在 VS Code 原生编辑器中打开 DSH 中的文件

Status: **DRAFT · DESIGN ONLY（未实现）**
范围: `SKILL Studio for VS Code` 0.4.0 的下一阶段设计；不改变现有代码、不改变 DSH、不提交实现。
基线: DSH `0.2.2-rc.5`（`%LOCALAPPDATA%\Programs\DeepSeek Harness\resources\app.asar\dsh`，只读检查）· 扩展 `odango-chan.skill-studio` 0.4.0 · Companion `@odango-chan/dsh-skill-studio-theme-bridge` 0.4.0 · VS Code Desktop `1.149.x`（Windows 11）。
依据文档: [`vscode-unified-studio.md`](./vscode-unified-studio.md)（传输/主题契约）、[`vscode-dsh-chat.md`](./vscode-dsh-chat.md)（adapter 边界）。

---

## 0. 本轮上下文：这不是已实现的能力，也不授权实现

- 本工作树（`feat/vscode-ui-round`，基于 PR #14 head `66508db`）之前的两轮（0.2.0 传输轮、0.4.0 主题/托管实例轮，即 PR #13/#14 所覆盖的范围）都**没有**实现 IDE Bridge。两份现存 PoC 文档在各自的"刻意未做的事"中明确写了这一点：[`vscode-dsh-chat.md` §8](./vscode-dsh-chat.md)（"No IDE bridge. Clicking `SKILL.md` inside DSH does not open the VS Code editor yet"）、[`vscode-unified-studio.md` §8](./vscode-unified-studio.md)（"No IDE bridge: clicking a file inside DSH does not open the VS Code editor"，2026-12-08 轮次中文改写后为"无 IDE Bridge：点击 DSH 中的文件不会打开 VS Code 编辑器"）。
- 当前 UI 轮（本工作树）只处理 UI/主题表面，同样不包含 IDE Bridge；本文是该能力的**前置详细设计**，不是实现记录，也不是对实现的授权。
- 按 [`AGENTS.md`](../../AGENTS.md) §3/§9：新增"DSH 边界 + 源码/路径完整性 + 权限/安全"变化需要有 SR 与设计记录；本文可作为 IDE Bridge 的 FD/设计候选，但实施前仍需 IR→SR 追踪、设计评审与明确授权。Design Accepted ≠ Implemented ≠ PASS。
- 本文只写 `docs/poc/vscode-ide-bridge.md`；不修改 `vscode-extension/`、不修改其他文档、不 commit、不 push。

---

## 1. 目标与非目标

### 1.1 目标（Phase 1 可独立交付）

| ID | 目标 |
|---|---|
| G1 | 用户在 DSH Chat 中点击文件（聊天里的文件链接、工具行文件目标、`@file` 引用 chip、DSH 文件树、行引用）时，在 **VS Code 中间编辑器列**打开该文件。 |
| G2 | 使用官方 VS Code API：`workspace.openTextDocument` + `window.showTextDocument`，目标列固定 `ViewColumn.One`；不使用第三方编辑器补丁或私有命令。 |
| G3 | 已有同文件标签页时 **reveal/focus 现有标签页**，不重复打开；不移动、不复制用户已打开的标签。 |
| G4 | 保留未保存（dirty）缓冲区：不 save、不 revert、不写文件、不触发格式化。 |
| G5 | 携带 DSH 提供的 `line` 定位并选中/揭示该行；`column` 预留（DSH 0.2.2 不提供）。 |
| G6 | 通过新增的 **IDE Bridge** 在 DSH 页面（Companion）与 VS Code 扩展宿主之间传递请求，具备：per-render nonce、会话/实例绑定、来源校验、版本协商、防重放、大小/速率限制与审计日志。 |

### 1.2 非目标（明确不做）

| ID | 非目标 |
|---|---|
| N1 | 不做 Phase 1 的写操作：不保存、不改文件、不应用 Agent 变更、不创建/删除文件。 |
| N2 | 不修改 DSH 上游（Harness 仓库）、不新增 Host 插件、不写用户 DSH profile、不要求 DSH 发版。 |
| N3 | 不修改 VS Code 核心、不 patch workbench、不使用 `vscode.d.ts` 之外的私有 API/命令。 |
| N4 | 不侵入 DSH DOM：不 `querySelector` DSH 渲染结果、不给 DSH 文档注入 `<style>/<script>`、不劫持点击事件（详见 §15）。 |
| N5 | 不做 `child_process`/`shell.openExternal` 等任意命令执行或"在系统默认应用打开"。 |
| N6 | 不支持 vscode.dev / Web 扩展宿主（无 Node 运行时，现有产品边界不变）、不支持 Remote/WSL/virtual workspace。 |
| N7 | 不做 Phase 1 的"反向"能力（VS Code 打开文件 → 同步到 DSH 预览）；不做多用户/远程 DSH。 |
| N8 | 不改变现有主题同步、托管实例所有权、adapter 认证模型；IDE Bridge 只**复用**它们。 |

---

## 2. 研究结论：DSH 0.2.2-rc.5 有没有"打开文件"事件？

> 结论先行：**没有**。0.2.2-rc.5 的 Web 客户端把"打开文件"实现为一个**操作**而非**事件**：所有入口最终调用 `ctx.sidebarRight.openResource(address, options)`；客户端没有"文件已被打开/显示"的可订阅事件，也没有面向宿主的 open/reveal command。因此本设计没有采用"监听官方 file-open 事件"，而是用 DSH **官方声明的第三个 Tab 类型扩展位**（band = `extension`）做最小拦截，详见 §2.4。

### 2.1 检查过的 API 面与事实

| # | 事实 | 证据（安装内源码，只读） |
|---|---|---|
| F1 | 打开文件的唯一导航控制器是 `ISidebarRight.openResource(address, options?)` / `openTab(kind, options?)`；凡进入右栏的入口都收敛到它 | `@deepseek-ai/dsh-client-ui-sidebar-right/src/client/service.ts:25-31, 216-250, 380-406` |
| F2 | 聊天文件链接 → `openFile` → `ctx.sidebarRight.openResource(fileAddressFor(...))`，行号走 `params: { line }` 而不是地址 | `@deepseek-ai/dsh-client-ui-chat/src/client/apply.ts:260-281` |
| F3 | 工具行文件目标、`@file` 引用、文件树、交付物、行引用同样走 `openFile`/`openResource` | `ui-tool/src/client/tool/components/ToolRow.tsx:235-241`；`ui-reference/src/client/index.ts:63-68,169`；`ui-sidebar-files/src/client/FilesBody.tsx:47-48` |
| F4 | 可观测面只有 `openTabs`（`SidebarRightOpenTab[]`）与 `mounted`；`openTabs` 元素仅 `{sessionId, tabId, kind, contentId}`，**没有路径、没有行号、没有"revision"** | `ui-sidebar-right/src/client/tab-inventory.ts:8-13`；`service.ts:79-80, 303-305` |
| F5 | 因此 `openTabs` 只能"发现新标签出现"，不能覆盖"同一文件再次点击（reveal 已有 tab）"，而后者恰恰是需求 G3/G5 的核心场景 | 同 F4；`service.ts:510-531`（reveal 不改变 membership） |
| F6 | 官方 Tab 类型扩展位：`ctx.sidebarRightTabs.register({ id, kind, patterns, priority, canOpen, title, multiple, keepMounted })`；`extension` band 优先级最高（"a type from outside the product"） | `ui-sidebar-right/src/client/tab-registry.ts:41-60, 93-139` |
| F7 | Tab body 通过 keyed 座位 `sidebar.right.pane.tab`（key = definition.id）注册；组件从框架拿到 `useTabInfo()`，其中 `tab.navigation` 含 `{ address, params, revision }`，且**每次导航（含 reveal 已有 tab）都会递增 revision** | `ui-sidebar-right/src/client/contract/slots.ts:59-64, 109-121, 211-220`；`tab-domain.ts:136-142`（`navigate()` 对已有记录 `revision + 1`） |
| F8 | 文件资源地址语法：`dsh-resource://file/session/<sessionId>/<path>`；`parseFileAddress` 是浏览器安全的共享工具 | `@deepseek-ai/dsh-util-workspace-path/README.md:22-29`；`@deepseek-ai/dsh-api-workspace-files/README.md:90-98` |
| F9 | DSH 提供的文件导航参数只有 `line?: number`，**没有 column** | `ui-sidebar-documentpreview/src/client/index.ts:65-70`；同包 README "Navigation" |
| F10 | DSH 的 `session.openWorkspacePath({path, action})` 只做"系统原生应用打开 / 文件管理器 reveal"；`dsh-host-open-in-app` 的固定目录里包含 VS Code，但语义是**用 `code` 打开目录**，不是当前窗口的编辑器 | `ui-open-in-app/src/client/open-path.ts:36-51, 87-106`；`dsh-host-open-in-app/README.md:52-64, 108-112` |
| F11 | 外部进程无法向 client plugin 推送消息（无 host→client 通道），client 只能使用自己实现的 `postMessage` | [`vscode-unified-studio.md` §1 Gate 0](./vscode-unified-studio.md)（"External→client messaging"行） |
| F12 | DSH 0.2.2-rc.5 **不把 `--patch` row 的 `config` 投递给 client half**，所以 Companion 的 nonce 不能靠 patch 注入，只能靠父窗口握手 | [`vscode-extension/dsh-companion/client.js`](../../vscode-extension/dsh-companion/client.js) 239-243 行注释；[`vscode-unified-studio.md` §3.2](./vscode-unified-studio.md) |
| F13 | Web 组合确实挂载了这些包（右栏、文档预览、引用、chat、open-in-app） | `@deepseek-ai/dsh-web-app/cordis.patch.yml:287,315,326,358,418`；`dsh-web-app/package.json` 版本均为 `0.2.2-rc.5` |
| F14 | Companion 是真实 DSH client plugin（可用 `ctx` 服务、可 `require('react')`、可用 `ctx.effect`/`ctx.slots`）；body 组件收到的 `useTabInfo` 是普通 prop | `dsh-doc` skill 模板 `templates/decoration/client.js:1-22`；`ui-sidebar-documentpreview/src/client/index.ts:83-131`；`TextPreview.tsx:67-72` |

### 2.2 被排除的候选方案

| 候选 | 为什么不用 |
|---|---|
| A. 监听官方 file-open 事件 | 不存在（F1–F5）。 |
| B. 只订阅 `ctx.sidebarRight.openTabs`（观察式） | 能发现"新标签"，但**漏掉重复点击/同文件 reveal**（F5），也没有行号；且需要 Companion 主动解析地址。可作为 Phase 2 的降级模式（配置 `observe`），不能作为 Phase 1 主路径。 |
| C. 用 `session.openWorkspacePath` 让 DSH 调起 `code` | 语义是"系统应用打开目录/文件管理器 reveal"（F10）；会用 `code` CLI 新开窗口或交给系统默认应用，不是当前窗口中间列，且丢失 dirty/现有标签语义。 |
| D. 在 DSH 页面注入脚本劫持点击 / 解析 DOM | 违反 N4 与 DSH 插件规则（不得读其他插件 DOM、不得改页面结构），且 DSH DOM 任何版本都可能变化。 |
| E. 改 Harness 核心或新增 Host 插件 | 违反 N2；需要 DSH 发版与 profile 变更。 |
| F. 让 Companion 直接开一个回环 HTTP 端口接收"打开"请求 | 新增监听面、需要自己的 CORS/Origin/secret 管理，收益为零（frame 已可 `postMessage`），且与现有 adapter 的单一边界冲突。 |

### 2.3 采用的机制（最小官方 API hook）

Companion 在**握手成功后**，用 `ctx.sidebarRightTabs.register` 声明一个 `priority: 'extension'` 的 Tab 类型，认领所有 `dsh-resource://file/**` 地址：

```js
ctx.sidebarRightTabs.register({
  id: '@odango-chan/dsh-skill-studio-ide-bridge/file',
  kind: 'skill-studio-vscode-file',       // 自己的 kind，保留 builtin 'text' 预览可回退
  patterns: ['dsh-resource://file/**'],
  priority: 'extension',                   // 高于 builtin/fallback；DSH 明确允许外部类型
  canOpen: (address) => parseSessionFileAddress(address) !== undefined,
  title: (address) => basename(address),
})
```

- 之后**任何** `openResource(fileAddress)`（含重复点击）都会被 DSH 路由到 Companion 的 body；body 从 `useTabInfo().tab.navigation` 取 `address`、`params.line`、`revision`，向父窗口转发一次打开请求。这满足"每次点击都生效"（F7），且完全走官方扩展位，不做 DOM。
- 选中独立 `kind` 的原因：builtin 文档预览的 kind 是 `text`（`ui-sidebar-documentpreview` 注册），保留它，body 上的"在 DSH 中预览"按钮可以用 `ctx.sidebarRight.openResource(address, { kind: 'text', replaceTab: true })` 把内容交还给 DSH 原生预览。若直接 shadow `text`，就无法再按 kind 找回 builtin。
- 该注册只在"已握手 + 协议版本匹配 + 配置开启 + 内嵌于 VS Code"时执行；未握手时 Companion 不注册，DSH 保持原生行为（§9 降级）。

### 2.4 还需 DSH 上游确认的点（摘要，详见 §14）

`extension` band 的 Tab 类型接管文件地址是否是**稳定契约**（README 明确允许外部类型，但 DSH API 仍是 Developer Preview）；DSH 是否计划提供官方 `resource/opened` 事件或 IDE 定位 API；`line` 之外是否补 `column`；row config 是否会在未来版本投递到 client half（影响 nonce 分发方式）。在这些确认前，实现必须锁定 `0.2.2-rc.5` 并在启动时做版本门禁（现有 `SUPPORTED_DSH_SERIES = "0.2.2"`，见 `view.js:67`）。

---

## 3. 端到端架构

```text
┌──────────────────────────── VS Code Window ────────────────────────────┐
│                                                                        │
│  ┌────────────┐   ┌──────────────────────────────┐   ┌──────────────┐  │
│  │ Explorer / │   │  Editor Groups               │   │ Secondary    │  │
│  │ 其它视图    │   │  [ViewColumn.One = 中间列]    │   │ Side Bar     │  │
│  └────────────┘   │  SKILL.md / procedure.py …   │   │ (Webview)    │  │
│                   └──────────────────────────────┘   │  shell.js    │  │
│                                                      │   └─ iframe   │  │
│                                                      │      │       │  │
│  ┌───────────────────────────────────────────────────┼──────┼───────┘  │
│  │ Extension Host (Node, 本扩展)                       │      │          │
│  │                                                    ▼      ▼          │
│  │  view.js (DshChatView)                        adapter (127.0.0.1)     │
│  │   ├─ 实例所有权 / adapter / shell 消息处理  ───────►  DSH Web Host     │
│  │   ├─ ide-bridge.js  (IDE Bridge 控制器)              (real DSH UI)   │
│  │   │    ├─ 校验 nonce/instance/protocol/size/rate      └─ Companion   │
│  │   │    └─ ide/path-policy.js (纯函数, 可单测)                        │
│  │   └─ ide/editor.js  (openTextDocument/showTextDocument)             │
│  └────────────────────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────────────┘
```

职责边界：

| 组件 | 职责 | 不负责 |
|---|---|---|
| DSH Web UI | 渲染聊天/工具/右栏；把点击变成 `openResource` 意图 | 不感知 VS Code |
| Companion（`dsh-companion/client.js`） | 接管 `dsh-resource://file/**` Tab；解析地址/行号；握手；发 `ide-open-file`；渲染结果卡片；结果回显 | 不做路径安全判定、不碰文件系统、不调 VS Code API |
| Webview shell（`chat/shell.js`） | 构造 IDE nonce；frame↔host 中继；校验 frame origin/source/nonce；大小/速率闸门；结果回传 | 不理解路径语义 |
| Extension Host `ide-bridge.js` | 请求 schema 校验、实例/nonce/generation 校验、防重放、路径策略、用户确认、调用编辑器、审计 | 不渲染 DSH UI |
| `ide/path-policy.js` | 纯函数：绝对化、规范化、realpath、根边界、大小写、拒绝码 | 不弹窗、不调 vscode |
| `ide/editor.js` | `openTextDocument`+`showTextDocument`、reveal/selection、非文本/缺失处理 | 不做安全决策 |
| `chat/host.js` adapter | 保持现有：只 127.0.0.1、frame 入口 secret、fetch-metadata 门禁、无 CORS、字节透传 | 不新增 IDE 路由 |

---

## 4. 关键时序

### 4.1 握手（frame 每次加载/每次 shell 重渲染）

```text
Companion (frame)              Shell (webview)                Extension Host
      │                            │                              │
      │  (frame load)              │  renderShellHtml()           │
      │                            │◄── ideNonce=createNonce() ───┤ (每次渲染)
      │                            │  iframe.src = adapter URL    │
      │  postMessage(hello-request, "*")                          │
      │───────────────────────────►│                              │
      │                            │ 校验 event.origin/source      │
      │◄── hello{protocol,nonce,capabilities,parentOrigin} ───────│ (shell 用渲染时 stamp 的 IDE 常量组装)
      │ 校验 parentOrigin; 保存 nonce                              │
      │ 注册 file tab type + body                                  │
      │  postMessage(ready{protocol,nonce,companionVersion}, "*")  │
      │───────────────────────────►│                              │
      │                            │ vscode.postMessage(ide-bridge-ready)
      │                            │─────────────────────────────►│
      │                            │                              │ 记录 ready + 版本
```

若 10 s 内没有 ready：扩展不宣称 IDE Bridge 可用（`patch({ ideBridgeReady:false })`），DSH 预览保持原样。

### 4.2 正常打开（含行定位）

```text
User        DSH UI            Companion            Shell           ExtHost             Editor
 │  click      │                  │                  │                │                  │
 │────────────►│ openResource(file…, params:{line}) │                │                  │
 │             │─────────────────►│ useTabInfo()     │                │                  │
 │             │                  │ revision++       │                │                  │
 │             │                  │ postMessage(ide-open-file{nonce, version, sessionId, path, cwd?, line, requestId}) │
 │             │                  │─────────────────►│ origin/source/nonce/size/rate  │
 │             │                  │                  │ vscode.postMessage             │
 │             │                  │                  │───────────────►│ schema/nonce/instance/路径策略 │
 │             │                  │                  │                │ realpath+边界判定 │
 │             │                  │                  │                │ openTextDocument │
 │             │                  │                  │                │ showTextDocument(One) ──────────►│ 打开/聚焦
 │             │                  │                  │◄── ide-open-result{ok,code,path} │
 │             │                  │◄── ide-open-result ──────────────│                │
 │             │                  │ 卡片显示"已在 VS Code 中打开"        │                │
```

### 4.3 重复点击 / 已打开文件（要求 G3）

Companion 的 body 在 `navigation.revision` 变化时都会发请求；`openTabs` 不参与主路径（F5）。扩展侧：
1. 规范化后命中 `tabGroups` 中已存在同 URI 的文本标签 → 使用该 group 的 `viewColumn` 调 `showTextDocument`（reveal/focus），不新建标签；
2. 命中 `workspace.textDocuments` 中 dirty 文档 → 复用同一 `TextDocument`，不保存、不覆盖；
3. 同 `(sessionId, tabId, revision)` 30 s 内只处理一次（防 body 重挂载重复触发）。

### 4.4 工作区外文件确认

```text
ExtHost:  lexical+canonical 判定 outside workspace
   ├─ showWarningMessage("DSH 请求打开工作区之外的文件：<canonical>", "仅本次打开", "始终允许此目录", "取消")
   ├─ 先回 result{ok:false, code:"needs-confirmation"}  → 卡片显示"等待确认…"
   ├─ 用户"仅本次打开" → 打开 → result{ok:true, code:"opened"}
   ├─ 用户"始终允许此目录" → workspaceState 白名单追加 canonical 目录 → 打开
   └─ 用户取消/120 s 超时 → result{ok:false, code:"outside-workspace"}
```

### 4.5 失败路径（摘要）

```text
Companion 发送后 3 s 内无 result        → 卡片："IDE Bridge 无响应"，提供"在 DSH 中预览"
shell 校验失败（origin/source/nonce）   → 丢弃 + 记一次 refusal，不回显
扩展校验失败（nonce/instance/协议/大小） → result{ok:false, code:"forbidden"|"version-mismatch"}
编辑器打开失败                          → result{ok:false, code:"editor-failed"}，日志含错误
超出速率                              → result{ok:false, code:"rate-limited"}
```

---

## 5. 传输与信任

### 5.1 复用现有通道，不新增监听面

IDE Bridge 完全复用 0.4.0 已验收的三段通道（[`vscode-unified-studio.md` §2/§5](./vscode-unified-studio.md)）：

1. **frame ↔ shell**：`window.postMessage`。frame 是 adapter origin 的 DSH 文档，shell 是 VS Code webview 文档。shell 只接受 `event.origin === frameOrigin` **且** `event.source === frame.contentWindow` 的消息（现有主题回传已用同一判定，[`chat/shell.js`](../../vscode-extension/chat/shell.js) 592-606 行；本设计沿用并加 nonce）。
2. **shell ↔ host**：`acquireVsCodeApi().postMessage` / `webview.postMessage`（现有 `MESSAGE` 协议，[`chat/shell.js`](../../vscode-extension/chat/shell.js) 35-55 行）。
3. **host ↔ DSH**：仍只有 extension 启动的 adapter（`host.js`），绑定 `127.0.0.1`、frame 入口一次性 secret、`Sec-Fetch-*` 策略、无 CORS、WebSocket upgrade 同门禁。IDE Bridge **不新增端口、不新增 HTTP 路由**。

### 5.2 通道认证：per-render nonce + 实例/代际绑定

| 层 | 材料 | 生成/存放 | 校验方 | 作用 |
|---|---|---|---|---|
| L1 frame 身份 | adapter origin、`frame.contentWindow` | shell 运行时 | shell | 拒绝嵌套 frame/其他页面/其他 webview 的伪造 |
| L2 通道 nonce | `ideNonce = createNonce()`，**每次 shell HTML 渲染重新生成** | 扩展宿主 `renderShellHtml()` 生成并保存；只通过 `hello` postMessage 交到 frame | shell（转发前）、扩展（再次） | 防重放、防旧 frame/旧渲染的残留消息 |
| L3 实例绑定 | `instanceId`、`ownsHost`、`agentNonce` 对应的受管实例记录 | `view.js` 的 `this.instance` / registry 记录 | 扩展 | 只接受本窗口当前受管实例帧的消息；恢复实例后旧帧失效 |
| L4 协议版本 | `version: 1`（major） | 常量 | 双方 | 版本不匹配 → 不接管、不打开 |
| L5 请求标识 | `requestId`（UUID）+ `seq`（每 frame 单调） | Companion | 扩展 | 去重、防重放、结果对账 |

> 与主题通道的关系：主题同步的 nonce 走 `agentNonce`（per-instance，可持久化于 registry）；IDE Bridge 使用**额外的 per-render nonce**，不写入 registry、不写入 URL、不进日志。两者互不替代：主题通道允许"渲染后补投递"，IDE 通道要求"当前渲染的帧"。

### 5.3 防重放、大小与速率

| 机制 | 规则 | 执行点 |
|---|---|---|
| 防重放 | `(requestId)` LRU 512 / 60 s 去重；`seq` 允许跳变但回退即拒；nonce 不匹配即拒；旧 generation 消息即拒 | shell + host 双重 |
| 大小 | 单条消息序列化 ≤ 16 KiB；`path` ≤ 4096 字符；`sessionId` ≤ 128；`line` 1..10,000,000 整数 | shell（转发前）、host（再次） |
| 速率 | shell：20 条/s 突发 40；host：10 条/s 突发 20；同 canonical path+line 300 ms 去抖 | shell + host |
| 超时 | 扩展处理 ≤ 2 s（不含用户确认）；Companion 等 result 3 s 后显示"无响应"；工作区外确认等待上限 120 s | 双方 |
| 审计 | host 每次 accept/refuse 记 `requestId, instanceId, sessionId, decision, code, canonicalPath, line, durationMs` 到 SKILL Studio OutputChannel；不记文件内容；不发送遥测 | host |

### 5.4 为什么不用专用认证通道（结论）

新开一个 extension-owned 回环 HTTP 端点、或让 Companion 从 frame URL 里读 adapter secret 后自建 fetch，都会把"frame 已可认证地 postMessage"这一现有事实，替换为需要自己实现 CORS/Origin/secret 生命周期的新边界，扩大攻击面且无收益。**采用 shell 中继**；专用通道仅作为 Phase 3 若 DSH 提供官方 host→client 通道时的候选。

---

## 6. 消息契约

### 6.1 握手消息（shell ↔ Companion）

```json
{
  "type": "skill-studio/ide-bridge-hello",
  "version": 1,
  "nonce": "<per-render random hex>",
  "instanceId": "f3a9…",
  "parentOrigin": "vscode-webview://…",
  "capabilities": ["open-file:v1"],
  "config": { "takeover": true, "outsideWorkspace": "confirm" }
}
```

```json
{
  "type": "skill-studio/ide-bridge-ready",
  "version": 1,
  "nonce": "<echo>",
  "companionVersion": "0.5.0",
  "capabilities": ["open-file:v1"],
  "takeover": true
}
```

Companion 在握手前先发 `skill-studio/ide-bridge-hello-request`（无需 nonce，只请求 hello）；shell 校验来源后单次回应，10 s 内最多 3 次，防止被反复触发。

### 6.2 打开文件请求（Companion → shell → host）

```json
{
  "type": "skill-studio/ide-open-file",
  "version": 1,
  "nonce": "6b1f…",
  "requestId": "9d2c1e0a-…",
  "seq": 17,
  "instanceId": "f3a9…",
  "sessionId": "session-1749aff2-…",
  "path": "scripts/when.py",
  "cwd": "C:\\Users\\…\\examples\\workspace",
  "line": 42,
  "reason": "line-reference",
  "source": "dsh-companion",
  "companionVersion": "0.5.0"
}
```

| 字段 | 类型 | 必填 | 语义 |
|---|---|---|---|
| `type` | string | 是 | 固定 `skill-studio/ide-open-file` |
| `version` | integer | 是 | 协议 major；仅接受 `1` |
| `nonce` | string | 是 | 当前渲染的 `ideNonce` |
| `requestId` | string | 是 | UUIDv4；结果对账与去重 |
| `seq` | integer | 是 | 每 frame 单调递增；回退拒收 |
| `instanceId` | string | 是 | 受管实例 id（与扩展记录比对） |
| `sessionId` | string | 是 | 从地址解析出的 DSH session |
| `path` | string | 是 | 地址中解码后的路径；相对路径相对 `cwd`（或实例工作目录） |
| `cwd` | string | 否 | 从 `sessions.list.byId[sessionId].cwd` 取得；缺失时扩展用实例工作目录 |
| `line` | integer | 否 | 1-based；来自 `navigation.params.line` |
| `column` | integer | 否 | 预留；DSH 0.2.2 不提供，出现时按 1-based 处理 |
| `reason` | enum | 否 | `file-open` \| `line-reference` \| `document-preview` \| `unknown`；**DSH 不暴露点击来源，只能由是否有 line 推断** |
| `source` | string | 是 | 固定 `dsh-companion` |
| `companionVersion` | string | 是 | 版本审计 |

> 安全前提：以上字段**全部视为不可信输入**。Companion 是"本产品部署进受管实例的代码"，但扩展侧必须独立完成 §7 的全部校验（防御纵深：路径正确性不能依赖调用方）。

### 6.3 结果消息（host → shell → Companion）

```json
{
  "type": "skill-studio/ide-open-result",
  "version": 1,
  "requestId": "9d2c1e0a-…",
  "ok": true,
  "code": "opened",
  "message": "",
  "canonicalPath": "C:\\Users\\…\\examples\\workspace\\scripts\\when.py",
  "line": 42
}
```

| `code` | 含义 | Companion 卡片 |
|---|---|---|
| `opened` | 新打开或 reveal 成功 | 已在 VS Code 中打开 |
| `revealed` | 命中已有标签并聚焦 | 已聚焦 VS Code 中的现有标签 |
| `needs-confirmation` | 工作区外，等待用户确认 | 等待确认…（随后收到终态） |
| `outside-workspace` | 用户拒绝/超时/策略禁止 | 未打开（工作区外） |
| `missing` | 文件不存在或不可读 | 文件不存在 |
| `not-text` | 非文本文件 | 不是文本文件 |
| `forbidden` | 校验失败（nonce/instance/路径非法/遍历/设备名等） | IDE Bridge 拒绝 |
| `version-mismatch` | 协议/Companion 版本不匹配 | 版本不匹配，请重连 |
| `unavailable` | Bridge 未就绪/transport down/未拥有实例 | IDE Bridge 不可用 |
| `rate-limited` | 超限 | 请求过于频繁 |
| `editor-failed` | VS Code API 异常 | 打开失败 |

### 6.4 版本策略

- `version` 是**协议 major**，只有完全相等才继续；Companion 已知 `1`，未来 `2` 需同时升级扩展与 Companion（两者版本目前强绑定：`deployCompanion()` 要求 companion version === extension version，[`chat/view.js`](../../vscode-extension/chat/view.js) 597-638 行）。
- `companionVersion` 仅审计；结果里若出现未知 capability，按"忽略未知、只执行已知"。
- DSH 版本门禁沿用现有 fail-closed：`SUPPORTED_DSH_SERIES = "0.2.2"`；不支持的 DSH 既不部署 Companion，也就没有 IDE Bridge。

---

## 7. 安全设计

### 7.1 威胁模型

| ID | 攻击者/场景 | 能力 | 缓解 | 残余风险 |
|---|---|---|---|---|
| T1 | 其他 VS Code webview / 其他扩展页面 | 能 `postMessage` 到任意窗口 | shell 只接受 `origin===frameOrigin && source===frame.contentWindow`；host 只接受来自本 view 的 `onDidReceiveMessage` | 无（除非 VS Code 自身被攻破） |
| T2 | 非本窗口/非受管实例的 DSH 帧 | 拿到旧 frame 的 URL 或被恢复的旧实例 | L2 per-render nonce + L3 instanceId/ownsHost/generation；恢复实例后旧帧消息拒收 | 同用户本地进程仍可读 registry 文件（不在本设计威胁范围） |
| T3 | 重放抓取到的消息 | 同 origin 页面脚本可截获 | nonce 每次渲染变；requestId LRU；seq 回退拒绝 | 同帧内恶意脚本可构造新消息（见 T5） |
| T4 | 路径穿越/符号链接/junction | 构造 `..`、symlink、UNC、设备名、ADS | §7.2 的纯函数策略；realpath 后二次边界检查；拒绝设备名/ADS/控制字符 | Windows 8.3 短名等边缘情况需测试覆盖 |
| T5 | 受管实例内被恶意 DSH plugin 注入 | 与 Companion 同 realm，可读 nonce、伪造消息 | 受管实例用扩展生成的隔离 profile（只加载本产品 Companion），不安装用户插件；扩展侧路径策略仍拒绝越权 | **同源恶意插件无法被 nonce 阻止**；此时安全性由"路径策略 + 无写能力"兜底，需要 DSH 侧进程隔离才能彻底解决（记为上游问题） |
| T6 | 命令注入 | 构造特殊路径 | 扩展**不使用** `child_process`/`shell.openExternal`；只把路径交给 VS Code `Uri`/文件 API | 无 |
| T7 | DoS | 高频消息/超大消息 | §5.3 大小/速率/去重/超时；确认弹窗串行化 | 单次弹窗仍可能打扰用户，用 30 s 合并提示 |
| T8 | 日志泄漏 | 路径含敏感信息 | 只记路径元数据到本地 OutputChannel，不记内容；不写遥测 | 本机同用户可读日志（可接受） |

### 7.2 工作区边界与路径策略（纯函数，可单测）

输入：`{ rawPath, cwd, workspaceFolders, platform, realpath, exists }`。步骤：

1. **类型/长度**：`rawPath` 为 string、非空、≤4096、无 NUL/控制字符（`[\u0000-\u001f\u007f]`），否则 `forbidden`。
2. **拒绝 URL/伪协议**：除 Windows 盘符（`^[A-Za-z]:[\\/]`）外，出现 `^[a-z][a-z0-9+.-]*:` 一律 `forbidden`（防止 `file:`、`vscode:`、`command:` 等）。
3. **绝对化**：Windows 盘符/UNC/`\\?\`、POSIX `/` 视为绝对；否则用 `cwd`（来自消息，必须本身是绝对路径且通过第 1-2 步，并且位于一个已知根内，否则 `forbidden`）拼接；`cwd` 缺失时用实例工作目录（`vscode-extension/chat/view.js` 的 `workspaceCwd()`，即 workspace 第一个 file 目录，否则 homedir；**无 workspace folder 时本设计直接禁用 Bridge**，见 §9）。
4. **词法规范化**：`path.win32.normalize` / `path.posix.normalize`（按平台）；解析 `..`；去掉尾部空格/点（Windows 语义）后再次检查；拒绝保留设备名（`CON, PRN, AUX, NUL, COM1-9, LPT1-9`，含带扩展名形式）。
5. **根集合**：所有 `workspaceFolders` 的 `file:` 目录（realpath）+ 实例工作目录；任一不是 `file` scheme（virtual/remote）→ Bridge 禁用（N6）。
6. **词法边界**：规范化后的绝对路径若不在任何根内 → 标记 `outside`；按策略进入确认流程（`confirm`）或直接拒绝（`deny`）。**用户确认前不对工作区外路径做 realpath/stat**，避免向根外探测存在性。
7. **realpath**：只对"根内路径"或"已被用户确认/命中白名单的 outside 路径"执行 `fs.realpathSync.native(absolute)`（Windows 返回真实大小写并解析 symlink/junction）。ENOENT → `missing`。
8. **canonical 边界**：对 canonical 路径再做一次根比较（大小写不敏感，Windows）；若词法在根内而 canonical 在根外 → `symlink-escape`，按 outside 处理并**降级为单次确认**（不提供"始终允许"）。白名单判定用 canonical 目录。
9. **比较规则**：Windows `path.win32.normalize(p).toLowerCase()`，比较时补尾分隔符避免前缀误判（`C:\work` vs `C:\workspace2`）；POSIX 保持大小写敏感。
10. **输出**：`{ kind: 'inside'|'outside'|'missing'|'forbidden', canonicalPath, root, line, column }`。编辑器只接收 canonical 路径。

### 7.3 确认与 allow-list 语义

- `showWarningMessage`（非 modal，避免阻塞扩展宿主）：`仅本次打开` / `始终允许此目录` / `取消`；消息包含 canonical 路径与"来自 DSH Chat"。
- "始终允许此目录"只把 **canonical 目录**写入 `context.workspaceState`（key `skillStudio.ideBridge.allowedRoots`，最多 8 项，按 workspace 隔离）；不写用户全局设置，不写文件系统。
- 不提供"始终允许此文件"；symlink-escape 路径只允许单次；父目录/盘根/homedir 允许也不特殊对待（用户自担风险，UI 明示）。
- 同一个 `requestId` 的确认只弹一次；连续 outside 请求 30 s 内合并为一条提示。

### 7.4 权限最小化

- 新增能力只有：读文件（`workspace.fs`/Node `fs` 仅用于 realpath 与大小探测）、打开编辑器、显示提示、写 workspaceState 白名单。**没有**任何写文件、执行命令、打开外部应用的路径。
- Companion 不接触文件系统；它只解析地址字符串并渲染卡片。
- 不改变 adapter、实例所有权、`DSH_HOME` 隔离、凭据读取路径；Companion 仍只部署进扩展自己启动的受管实例。

---

## 8. 编辑器行为规格

| ID | 行为 | 规格 |
|---|---|---|
| BE1 | 中间列 | 新文件固定 `vscode.ViewColumn.One`；禁止 `Beside`/`Two`/`Three` 作为"打开目标"；`workbench.editor.openPositioning` 等设置不参与。 |
| BE2 | 不造第三列 | 打开前读取 `window.tabGroups.all`：无编辑器组 → `One` 创建第一组；已有 2 组 → 仍用 `One`；**任何情况下不 split、不新建组**。DSH Chat 在 Secondary Side Bar，不占编辑器列。 |
| BE3 | reveal 现有 | 扫描 `tabGroups.all` 中 `TabInputText.uri` 与 canonical URI 相等（Windows 大小写不敏感）的 tab：存在则 `showTextDocument(uri, { viewColumn: group.viewColumn, preserveFocus: false, preview: false })`，返回 `revealed`。 |
| BE4 | 不重复 | 不调用任何会复制标签的 API；不 `vscode.open`；不创建 `WebviewPanel`。 |
| BE5 | 保留 dirty | 只 `openTextDocument`（对已打开文档返回同一 `TextDocument`，dirty 保留）；不 `save`/`saveAll`/`revert`/`applyEdit`；不触发格式化。 |
| BE6 | 预览模式 | `showTextDocument(..., { preview: false })`，避免占用/复用用户正在用的 preview 标签；若目标已是 preview 标签，pin 住是已知且可接受的结果。 |
| BE7 | line/column | `line` clamp 到 `[1, document.lineCount]`；有 line 时 `Range(line-1, 0, line-1, lineEnd)` 并 `revealRange(..., InCenterIfOutsideViewport)`；无 line 时不设 selection。`column` 预留：`column-1` 作为 selection start，clamp 到行内。 |
| BE8 | 非文本 | 以扩展/魔数启发式判断（前 8 KiB 含 NUL、已知二进制扩展名名单、Size 上限）；命中则不交给文本编辑器：`showInformationMessage("不是文本文件…", "在资源管理器中显示")` → `revealInExplorer`；返回 `not-text`。 |
| BE9 | 缺失 | `showWarningMessage("文件不存在：<canonical>", "在资源管理器中显示所在目录")`；返回 `missing`。 |
| BE10 | 多根工作区 | 相对路径解析顺序：消息 `cwd`（若通过校验且在某根内）→ 实例工作目录 → 各 workspace 根（按 VS Code 顺序，取第一个真实存在的候选）；最终用 `workspace.getWorkspaceFolder(uri)` 归属；无法归属则走 §7.2 第 6 步。 |
| BE11 | Windows 大小写 | canonical 路径用 `realpathSync.native` 得到真实大小写；比较统一 `path.win32.normalize + toLowerCase`，URI 使用真实大小写原样。 |
| BE12 | 编码 | Phase 1 只保证 UTF-8/ASCII；`openTextDocument` 遵循用户的 `files.autoGuessEncoding`，但不做编码转换、不写回；非 UTF-8 文档按 VS Code 自身的替换字符显示，日志记 `encoding-guess`。 |
| BE13 | 焦点 | 用户从 VS Code 内嵌 DSH 点击时窗口通常是焦点窗口：`preserveFocus: false`（把焦点交给编辑器）。若窗口未聚焦（例如外部触发的消息），`preserveFocus: true`，只准备内容不抢焦点。 |
| BE14 | 可配置 | `skillStudio.ideBridge.enabled`（默认 true）、`skillStudio.ideBridge.mode`（`takeover` 默认 / `observe` / `off`）、`skillStudio.ideBridge.outsideWorkspace`（`confirm` 默认 / `deny`）。配置在 frame 加载时读取；修改后由 shell 重渲染或点"重新连接"生效（Phase 1 文档化，不做热切换）。 |

---

## 9. 失败模式与降级

| 场景 | 检测 | 行为 | DSH 侧表现 | 恢复 |
|---|---|---|---|---|
| VS Code 窗口未聚焦 | `window.state.focused === false` | 仍打开，`preserveFocus: true` | 卡片"已在 VS Code 打开" | 用户切回窗口 |
| transport down（webview 关闭/扩展宿主重载） | Companion 3 s 无 result | 卡片"IDE Bridge 无响应" | 卡片按钮"在 DSH 中预览" | 重开 Chat/自动重握手 |
| 受管实例未就绪 | 扩展无 `this.instance`/`ownsHost=false` | 不部署 Companion → 不接管；扩展拒收 `unavailable` | 使用 DSH 原生文档预览 | 重新连接 |
| 消息来自 stale/非受管实例 | nonce/generation/instanceId 不匹配 | 拒收 + 审计；DSH 卡片收到 `forbidden` | 卡片"IDE Bridge 拒绝" | 重连后新帧重新握手 |
| 协议/Companion 版本不匹配 | `version !== 1` 或缺失 | 不注册接管；`version-mismatch` | 原生预览 | 升级 VSIX |
| Companion 未部署/加载失败 | 无 `ide-bridge-ready`（10 s） | `patch({ ideBridgeReady:false })`；主题同步不受影响 | 原生预览 | 重启实例 |
| 配置关闭 | hello 的 `config.takeover=false` | Companion 不注册 file tab type | 原生预览 | 改配置+重连 |
| 工作区外文件 | 路径策略 | 弹确认；拒绝则 `outside-workspace` | 卡片"未打开（工作区外）" | 用户改策略/加白名单 |
| 无 workspace folder / virtual workspace | 启动/握手时 | Bridge 禁用（§7.2 第 5 步）；不接管 | 原生预览 | 打开本地文件夹 |
| 文件不存在/不可读 | realpath/stat | `missing` | 卡片"文件不存在" | 文件恢复后重试 |
| 非文本文件 | 启发式 | `not-text` + revealInExplorer | 卡片"不是文本文件" | 用户另选工具 |
| 编辑器 API 抛错 | try/catch | `editor-failed` + 日志 | 卡片"打开失败" | 重试/重载窗口 |
| 速率/大小超限 | 闸门 | `rate-limited`/丢弃 | 卡片提示 | 降低点击频率 |

**关键降级原则**：IDE Bridge 任何一段失败都**不得影响 DSH Chat 本身**与主题同步；最差回退到 0.4.0 的原生文档预览行为。

---

## 10. 接口契约

### 10.1 扩展侧（TypeScript 形状）

```ts
// vscode-extension/chat/ide-bridge.js —— 控制器
const IDE_BRIDGE_LIMITS = {
  maxMessageBytes: 16 * 1024,      // 16 KiB
  maxPathLength: 4096,
  maxSessionIdLength: 128,
  minIntervalMs: 300,              // 同 path+line 去抖
  ratePerSecond: 10,
  rateBurst: 20,
  confirmationTimeoutMs: 120_000,
} as const;

interface IdeBridgeRequest {
  type: "skill-studio/ide-open-file";
  version: 1;
  nonce: string;
  requestId: string;
  seq: number;
  instanceId: string;
  sessionId: string;
  path: string;
  cwd?: string;
  line?: number;
  column?: number;
  reason?: "file-open" | "line-reference" | "document-preview" | "unknown";
  source: "dsh-companion";
  companionVersion: string;
}

interface IdeBridgeResult {
  type: "skill-studio/ide-open-result";
  version: 1;
  requestId: string;
  ok: boolean;
  code: IdeBridgeCode;
  message?: string;
  canonicalPath?: string;
  line?: number;
}

type IdeBridgeCode =
  | "opened" | "revealed" | "needs-confirmation" | "outside-workspace"
  | "missing" | "not-text" | "forbidden" | "version-mismatch"
  | "unavailable" | "rate-limited" | "editor-failed";

class IdeBridgeController {
  configure(options: {
    instanceId: string | null;
    nonce: string;
    generation: number;
    ownsHost: boolean;
    workspaceFolders: Array<{ uri: vscode.Uri; canonicalPath: string }>;
    instanceCwd: string | null;
  }): void;
  handleReady(message: unknown): void;
  handleOpenFile(raw: unknown): Promise<IdeBridgeResult>;   // 永不 throw
  diagnostics(): {                              // 并入现有 diagnostics()
    ready: boolean; protocol: 1; generation: number;
    nonceConfigured: boolean; ownsHost: boolean;
    counters: { accepted: number; refused: number; opened: number; revealed: number; confirmed: number };
    lastRequest: { at: string; code: IdeBridgeCode; reason?: string } | null;
    allowedRoots: string[];
  };
  dispose(): void;
}

// vscode-extension/ide/path-policy.js —— 纯函数（不 import vscode）
type PathDecision =
  | { kind: "inside"; canonicalPath: string; root: string }
  | { kind: "outside"; canonicalPath: string | null; reason: "outside-workspace" | "symlink-escape" }
  | { kind: "missing"; canonicalPath: string }
  | { kind: "forbidden"; reason: string };

function decideTarget(input: {
  rawPath: string; cwd?: string; roots: string[];
  platform: NodeJS.Platform;
  realpath: (p: string) => string;      // 注入，便于单测
  stat: (p: string) => { size: number; isFile: boolean } | null;
}): PathDecision;

// vscode-extension/ide/editor.js —— 只做 VS Code API
async function openInEditor(target: {
  canonicalPath: string; line?: number; column?: number;
}): Promise<{ code: "opened" | "revealed" | "missing" | "not-text" | "editor-failed" }>;
```

### 10.2 Companion 侧（`dsh-companion/client.js` 新增段落）

```ts
interface IdeBridgeClient {
  start(hello: IdeBridgeHello): void;        // 校验 parentOrigin，注册 tab type/body，回 ready
  sendOpenFile(intent: {
    sessionId: string; path: string; cwd?: string;
    line?: number; column?: number; reason?: string;
  }): void;                                   // 带 nonce/requestId/seq；未 ready 时直接进"不可用"状态
  onResult(listener: (result: IdeBridgeResult) => void): () => void;
  state(): { status: "idle" | "waiting" | "ready" | "unavailable" | "version-mismatch"; lastCode?: string };
  dispose(): void;
}

// 注册（握手成功 + config.takeover + version 匹配时）
function registerFileTabType(ctx: ClientContextLike, client: IdeBridgeClient): () => void;
function FileBridgeBody(props: {
  useTabInfo(): {
    sidebar: { expanded: boolean; fullscreen: boolean };
    panel: { id: string; isFloating: boolean };
    tab: {
      id: string; contentId: string; title: string;
      navigation: { address: string; params?: { line?: number }; revision: number };
      visible: boolean; actions: { close(): void; openResource(...): void };
    };
  };
}): React.ReactElement;
```

实现约束：
- `factory(require)` 内 `const React = require("react")`（官方模板格式，`dsh.client` 模块表提供 React）。
- 所有注册包在 `ctx.effect(...)` 里；`ctx.inject(['slots','sidebarRightTabs','sidebarRight','sessions'], scope => ...)` 做**可选**注入，保证没有这些服务的 DSH 版本上主题同步仍工作（与 0.4.0 的 fail-closed 策略一致）。
- 不新增 Companion 文件（保持 `deployCompanion()` 只拷贝 `index.js/client.js/package.json` 的现状；代码写进 `client.js`），版本号与扩展同步 bump（版本强校验）。
- 不做 DOM 查询；body 只读 `useTabInfo()` 与 `ctx` 服务。

### 10.3 JSON Schema（请求，草案）

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "additionalProperties": false,
  "required": ["type", "version", "nonce", "requestId", "seq", "instanceId", "sessionId", "path", "source", "companionVersion"],
  "properties": {
    "type": { "const": "skill-studio/ide-open-file" },
    "version": { "const": 1 },
    "nonce": { "type": "string", "minLength": 16, "maxLength": 128 },
    "requestId": { "type": "string", "format": "uuid" },
    "seq": { "type": "integer", "minimum": 1 },
    "instanceId": { "type": "string", "minLength": 8, "maxLength": 128 },
    "sessionId": { "type": "string", "minLength": 1, "maxLength": 128 },
    "path": { "type": "string", "minLength": 1, "maxLength": 4096 },
    "cwd": { "type": "string", "maxLength": 4096 },
    "line": { "type": "integer", "minimum": 1 },
    "column": { "type": "integer", "minimum": 1 },
    "reason": { "enum": ["file-open", "line-reference", "document-preview", "unknown"] },
    "source": { "const": "dsh-companion" },
    "companionVersion": { "type": "string", "maxLength": 32 }
  }
}
```

### 10.4 版本与能力协商规则

- 只接受 `version === 1`；未知字段直接拒（`additionalProperties:false`），避免未来字段被旧实现误解释。
- capability 列表向下兼容：扩展只实现 `open-file:v1`；Companion 的未知 capability 忽略。
- 双方都不假设 DSH 上游行为：所有 DSH 依赖面（`sidebarRightTabs`、`openTabs`、`navigation.revision`、`sessions.list.cwd`）在握手时探测存在性，缺一样就降级（只握手、不接管，或完全不启用）。

---

## 11. 测试与验收

### 11.1 单元测试（`vscode-extension/test/unit/`，纯 Node，无 VS Code）

| ID | 场景 | 期望 |
|---|---|---|
| U1 | 请求 schema：缺字段/多字段/错类型/`version:2`/未知 type | 全部 `forbidden`，不抛异常 |
| U2 | `path` 含 NUL/控制字符/`file:`/`vscode:`/`command:` | `forbidden` |
| U3 | 相对路径 + `cwd` 在根内 | 解析为根内绝对路径，`inside` |
| U4 | `..` 穿越（`../../secret`） | 规范化后 `outside`/`forbidden`，不弹确认 |
| U5 | Windows 大小写变体（`C:\WORK` vs `c:\work`） | 判定为同一根内；`inside` |
| U6 | 根前缀陷阱（`C:\work` vs `C:\workspace2`） | 不误判 inside |
| U7 | symlink/junction 指向根外（注入 realpath） | `outside` + `symlink-escape`，不提供 always-allow |
| U8 | 根内缺失文件 | `missing`，不是 `outside` |
| U9 | 根外路径（未确认） | `outside`；不调用注入的 `stat`（不探测根外存在性）；`deny` 模式直接拒绝 |
| U10 | 设备名 `CON`、ADS `a.txt:stream`、尾部点/空格 | `forbidden` |
| U11 | nonce 不匹配 / 旧 generation / instanceId 不符 | `forbidden`，记录审计 |
| U12 | 重复 `requestId` / `seq` 回退 | 第二次被拒，编辑器只打开一次 |
| U13 | 超大小（>16 KiB）与超速率 | 拒绝且不弹窗 |
| U14 | line 0 / 负数 / 超过 `lineCount` | clamp，不越界 |
| U15 | allow-list：allow 目录后同目录再次 outside | 自动允许；未允许目录仍确认；白名单上限 8 |

### 11.2 集成测试（`test/desktop`，真实扩展宿主）

| ID | 场景 | 期望 |
|---|---|---|
| I1 | 受管实例启动 + Companion 部署 | 收到 `ide-bridge-ready`，`diagnostics().ideBridge.ready === true` |
| I2 | 伪造 nonce 的 `ide-open-file` 直接投递到 view | 被拒；无编辑器打开；审计含 `forbidden` |
| I3 | 非受管实例/未连接时投递 | 拒收；`unavailable` |
| I4 | adapter 既有认证回归 | 现有 13/13 + 主题测试继续 PASS（不回归） |
| I5 | shell 渲染产物契约 | 含 hello/relay/size/rate 标记；无 `onclick=`/DOM 注入字符串；`check-manifest` 增加断言 |
| I6 | 扩展宿主重载/实例恢复 | 新 generation 握手成功；旧帧消息被拒 |

### 11.3 Windows GUI 验收步骤（真实窗口，逐条对应需求）

| # | 步骤 | 通过标准 | 关联需求 |
|---|---|---|---|
| A1 | 打开工作区，`SKILL Studio: Open DSH Chat`，等 Chat 就绪 | 右栏出现真实 DSH；diagnostics 中 `ideBridgeReady:true` | R2/R8 |
| A2 | 让 Agent `read` 一个工作区文件，点击工具行里的文件目标 | 中间编辑器列打开该文件，光标/选中在该行 | G1/G2/G5 |
| A3 | 再点同一文件同一行 | 现有标签被聚焦，`tabGroups` 数量不变 | G3 |
| A4 | 在编辑器里修改文件不保存（dirty），再点 DSH 中该文件 | dirty 标记保留，内容未被覆盖/保存 | G4 |
| A5 | 点击工作区外文件（如 `C:\Windows\win.ini`）的引用 | 弹确认；取消→不打开；仅本次→打开；始终允许同目录→不再弹 | G1/R4/R5 |
| A6 | 点击二进制文件（.png/.pdf） | 不打开为文本，弹提示并可 reveal | R5 |
| A7 | 点击不存在文件 | 提示"文件不存在"，不创建文件、不报扩展错误 | R6 |
| A8 | 多根工作区中点击第二根内文件 | 在正确根内解析并打开；`getWorkspaceFolder` 正确 | R6 |
| A9 | 点击 `scripts/when.py:12` 形式的行引用 | 打开并 reveal 第 12 行 | G5 |
| A10 | 关闭/重开 Chat、扩展宿主重载后重复 A2 | 仍可打开；旧帧消息无效果 | R8 |
| A11 | 两个 VS Code 窗口各自 DSH | 各窗口只打开自己实例的消息；互不串扰 | R8 |
| A12 | 禁用 `skillStudio.ideBridge.enabled` 后点击文件 | DSH 原生预览（无接管），VS Code 不打开 | R3 |
| A13 | 打开文件后检查编辑器列数/布局 | 中间列打开，无新第三列；DSH Chat 仍在右栏 | G2/R5 |
| A14 | 日志与审计 | OutputChannel 有每条请求的 accept/refuse 记录，无文件内容 | R9 |

验收证据（沿用现有 `docs/evidence/vscode/` 风格）：截图（中间列打开、dirty 保留、确认弹窗、多根）、`results.json` 逐条结果、OutputChannel 摘录、`tabGroups` 计数快照。

### 11.4 "无写操作"验证

- 在 A2–A9 前后比较目标文件 mtime/size/hash（只读校验）：不变化；
- 全程 grep 扩展 bundle：无 `writeFile`/`save`/`applyEdit`/`revert` 于 IDE Bridge 路径（`check-manifest.mjs` 加断言）；
- dirty 缓冲区前后 `document.isDirty === true`、内容 hash 不变。

---

## 12. 分阶段实施计划

### Phase 1 — MVP（可独立交付的 "打开/focus/reveal"）

范围：G1–G6 + §7 全部安全策略 + §8 BE1–BE14 + 审计；DSH 预览接管（`takeover` 默认）；失败回退原生预览。

| 任务 | 触点（文件） | 依赖 | 风险 |
|---|---|---|---|
| P1.1 纯策略模块 + 单测 | `vscode-extension/ide/path-policy.js`（新）、`test/unit/ide-bridge.cjs`（新，或并入 `run.cjs`） | 无 | 低（纯函数） |
| P1.2 编辑器操作薄层 | `vscode-extension/ide/editor.js`（新） | VS Code 1.91 API | 低-中（tabGroups/showTextDocument 行为需 GUI 验证） |
| P1.3 IDE Bridge 控制器 | `vscode-extension/chat/ide-bridge.js`（新） | P1.1/P1.2、`log/patch/output` | 中（校验/确认/去重/审计） |
| P1.4 view 接线 | `chat/view.js`（实例信息、per-render nonce、消息 case、dispose、diagnostics） | P1.3 | 中（不改现有生命周期语义） |
| P1.5 shell 中继 | `chat/shell.js`（IDE 常量、hello、relay、大小/速率、result 回传、测试标记） | P1.3 | 中（与现有 theme relay 共存） |
| P1.6 Companion 改造 | `dsh-companion/client.js`（握手、tab type/body、去重、结果卡片）、`dsh-companion/package.json`（版本） | P1.5 + DSH 源码事实 | **中-高**（DSH Developer Preview 扩展位；需真实实例验证） |
| P1.7 配置与 manifest | `vscode-extension/package.json`（`skillStudio.ideBridge.*`、版本 0.5.0）、`scripts/check-manifest.mjs`（契约断言） | P1.6 | 低 |
| P1.8 测试与验收 | unit/desktop/GUI 扩展；截图与结果记录 | 全部 | 中 |

**Phase 1 DoD**
- `npm run test:unit`（含新增 U1–U15）全绿；`npm run check` PASS；`npm run test:desktop` 含 I1–I6 PASS；
- Windows GUI A1–A14 全 PASS 且有证据；
- 关闭 IDE Bridge 时行为与 0.4.0 完全一致；主题同步、实例所有权、adapter 安全测试零回归；
- 文档：SR（需求）、实现记录（evidence）、CHANGELOG/README 更新由后续实现轮负责，本文不代写。

### Phase 2 — 加固与 UX（不依赖 DSH 上游）

- 配置模式 `observe`（只订阅 `openTabs` 做 best-effort，保留 DSH 预览）、`off`；
- allow-list 管理命令（查看/清空）、确认文案与文件路径展示优化；
- 多根/编码/边界用例补全；`not-text` 提供"仍以文本打开"显式动作；
- 可选：显式 "在 VS Code 中打开" 动作（在我们的 Tab 卡片/命令面板），不依赖点击接管；
- 兼容矩阵：DSH 0.2.2-rc.x 升级回归脚本；扩展版本 0.5.x。
- 风险：低；DoD：配置/命令/测试 + GUI 回归 PASS。

### Phase 3 — 上游依赖（被 §14 问题阻塞）

- 若 DSH 提供官方 `resource/opened` 事件或 IDE 定位 API：移除 Tab 接管，改为订阅事件（保持协议不变，扩展侧只需换输入源）；
- 若 DSH 支持 `params.column` / 更精确的 reveal 参数：补齐 column；
- 若 DSH 提供 host→client 通道：握手可改为 host 侧下发 nonce（减少一层 shell 中继）；
- 若 DSH 明确支持"外部 IDE 消费者"契约：声明为受支持集成，而不是依赖 band 行为。
- 风险：**高/阻塞**；DoD 取决于 DSH 版本与契约确认。

---

## 13. 需求追踪矩阵

| 需求 | 章节 | 验收 |
|---|---|---|
| R1 目标+非目标 | §1 | 评审确认 |
| R2 端到端架构与 ASCII 时序 | §3、§4 | A1/A2 |
| R3 传输与信任（nonce/session/origin/schema/replay/limit/audit） | §5、§6 | I1–I6、U11–U13、A14 |
| R4 安全（边界、规范化、遍历、symlink、确认、无命令执行、最小权限） | §7 | U4–U10、U15、A5 |
| R5 编辑器行为（中间列、去重、dirty、非文本、缺失、行列、多根、大小写、无第三列） | §8 | A2–A13、U14 |
| R6 失败模式与降级 | §9 | I3、A10–A12 |
| R7 接口契约（TS/JSON Schema） | §10 | 代码评审 |
| R8 测试（unit/integration/GUI） | §11 | 全部 PASS |
| R9 分阶段计划 + DoD | §12 | 评审确认 |
| R10 上游待确认 | §14 | 评审确认 |
| R11 明确禁止事项 | §15 | 评审确认 |

---

## 14. 必须在 DSH 上游确认的问题

| # | 问题 | 当前依据 | 不确认时的影响 / 设计让步 |
|---|---|---|---|
| Q1 | 0.2.2-rc.5 之后，`ctx.sidebarRightTabs.register` 的 `priority: 'extension'` 接管 `dsh-resource://file/**` 是否仍是受支持契约？ | README 明确"a type from outside the product"（tab-registry.ts:41-60）；但 DSH API 为 Developer Preview | 实现锁定 0.2.2 系列并 fail-closed；DSH 升级需兼容性验证（现有 `SUPPORTED_DSH_SERIES`） |
| Q2 | DSH 是否计划提供官方"文件被打开/reveal"事件或 IDE 定位 API？ | 0.2.2-rc.5 没有：已检索 client/host 源码 1182 个文件中 `openFile/open-file/reveal/openWorkspacePath` 等相关关键字，只有操作与 UI 回调，没有可订阅事件（F1–F5） | Phase 1 用 Tab 类型扩展位；Phase 3 再切换 |
| Q3 | `openResource` 的 `params` 是否会增加 `column` 或其他定位字段？ | 目前仅 `line`（F9） | `column` 预留；不承诺列级定位 |
| Q4 | `--patch` row 的 `config` 是否会在未来投递到 client half？ | 0.2.2-rc.5 不投递（F12），所以用握手 | 若未来投递，可改为配置注入 nonce + 能力开关；握手保留为兼容路径 |
| Q5 | client plugin 读取 `ctx.sessions.list.byId[id].cwd` 是否属于公开稳定 API？ | ui-chat/open-in-app 均这样用（apply.ts:275、open-in-app index.ts:79-82） | 若不稳定：Companion 不读 cwd，只用地址里的路径 + 扩展侧实例工作目录解析（多根场景精度下降，§8 BE10 已给出顺序） |
| Q6 | `dsh-resource://file/session/...` 地址语法是否稳定（含 `absolute/` 形式的语义）？ | util-workspace-path README | 只接管 `session` scope；`absolute` 维持 DSH 现状（无类型认领） |
| Q7 | 同一文件被"接管后再次点击"的 navigation revision 语义是否稳定？ | contract/slots.ts:109-121（revision 每次导航 +1） | 若变化：用 `openTabs` + `tab.navigation` 组合兜底；Phase 2 observe 模式 |
| Q8 | 多宿主环境（一个 DSH 页面被多个 embedder 嵌入/浏览器直接打开）下，Companion 如何判定"应接管"？ | 无官方 embedder 协商 | 只在收到 VS Code shell 握手且 `parentOrigin` 是 webview origin 时接管；纯浏览器打开保持 DSH 原生行为 |
| Q9 | 受管实例内若出现额外 DSH 插件（用户手工安装），Companion 的同 realm 信任边界如何收敛？ | 0.2.2 无进程级插件隔离 | 扩展侧路径策略兜底（T5）；建议 DSH 提供 plugin 权限模型，本设计不依赖 |
| Q10 | `showTextDocument` 在"文件已在另一编辑器组打开"时的去重语义是否有官方保证？ | VS Code 文档未把"不重复"写成硬保证 | 实现先扫 `tabGroups` 再 show；GUI A3 验证；若失败则在 Phase 2 改为"聚焦已有组"策略 |
| Q11 | DSH 是否会提供"外部 IDE 打开"的官方 Host API（类似 `openWorkspacePath` 但面向 IDE 客户端）？ | 目前只有 native open/reveal（F10） | 若提供，可替代本设计的 client 侧拦截；本设计可作为过渡 |

---

## 15. 明确禁止事项（实现轮必须遵守）

1. **禁止 DOM 劫持**：不得在 DSH 文档里 `querySelector`/`addEventListener` 接管点击、不得注入 `<style>/<script>`、不得读取/复刻 DSH 其他插件的 DOM/样式；只允许官方 slot/服务。
2. **禁止 monkey patch**：不得改写 `window.parent.postMessage`、DSH 全局对象、`ctx` 服务方法、VS Code 命令或扩展 API 原型。
3. **禁止修改 VS Code 核心**：不得改 workbench、不得调用未在 `vscode.d.ts` 暴露的命令/私有 API（现有 0.4.0 已按此执行，继续遵守）。
4. **禁止修改 DSH 上游/宿主**：不新增 host 插件、不改 `dsh-web-app` 组合、不写用户 profile、不要求 DSH 发版；Companion 仍只经 `--patch` 部署到扩展自启的隔离实例。
5. **Phase 1 禁止文件写入**：不 save/saveAll/revert/applyEdit/格式化/创建/删除/重命名；`fs` 只用 read/realpath/stat。
6. **禁止任意命令执行**：不用 `child_process`、`shell.openExternal`、`code` CLI、系统默认应用；路径只进 VS Code 文件 API。
7. **禁止默认放行工作区外**：outside-workspace 必须显式确认；"始终允许"只到目录级、只写 workspaceState、上限 8 项；symlink 逃逸只允许单次。
8. **禁止新增未认证监听面**：不新增端口/HTTP 路由；IDE 消息只走既有 shell 中继与 adapter 帧。
9. **禁止信任调用方**：Companion 传来的所有字段在扩展侧重新校验；nonce/instance/generation/协议任一不符即拒。
10. **禁止越权产品层**：不因 IDE Bridge 改变 Chat/主题/实例所有权/凭据读取；失败必须回退到 0.4.0 行为。
11. **禁止把本文当实现许可**：实施需 SR/设计评审/明确授权（AGENTS.md §9）；Design Accepted ≠ Implemented ≠ PASS。

---

## 16. 变更记录

| 日期 | 作者/模型 | 章节 | 变更 | 原因 | 关联 |
|---|---|---|---|---|---|
| 2026-12-08 | DeepSeek Harness（ide-bridge-designer） | 全文 | 建立 IDE Bridge 设计稿：DSH 能力研究、端到端架构/时序、nonce 通道、工作区边界与确认、编辑器行为、失败降级、契约、测试、分阶段计划、上游问题与禁止事项 | 下一阶段设计前置；现有 PR #13/#14 与 UI 轮均未实现 IDE Bridge | task-5；[`vscode-unified-studio.md`](./vscode-unified-studio.md)；[`vscode-dsh-chat.md`](./vscode-dsh-chat.md) |
