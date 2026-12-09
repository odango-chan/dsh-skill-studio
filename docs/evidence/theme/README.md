# 0.4.0 主题整改 · 真实 GUI 验收证据

本目录是 2026-12-08～2026-12-09 在 **真实 VS Code Desktop + 受管 DSH** 环境完成的主题整改验收证据，
包含三轮整改后的复测：第一轮六条 P2（字体生命周期、HC fallback、extraTokens 优先级、工具卡片、
nonce 通道），第二轮四条新增意见（P2-07 clear nonce、P2-08 CSPRNG、P2-09 工具卡片收紧、
P3-01 文档边界），第三轮 P3 收尾（P3-02 parent origin 信任边界、P3-03 PR 描述刷新）。
不是单元测试截图，也不是静态页面：所有断言读取运行中的 DSH 文档、Webview shell、扩展输出通道
和隔离 Profile 里的实例记录。

## 1. 环境与构建

| 项 | 值 |
|---|---|
| 时间 | 2026-12-08（前两轮）；2026-12-09 10:16–10:20 Asia/Shanghai（本轮 P3 复跑） |
| 代码 | 分支 `feat/theme-remediation`，Draft PR #21（base `feat/vscode-ui-round` @ `ce41386`） |
| OS | Windows 11 x64 |
| VS Code Desktop | `1.149.0`（`fd90a6deb021003d28f232fd2199a70348aa3d28`，Electron 43.8.13，Chromium 150） |
| DSH | `0.2.2-rc.5`（`9c2670d3bce5275e0d1610272958121af87787bb`） |
| 扩展 | `odango-chan.skill-studio 0.4.0`，由本轮 VSIX 安装到隔离 `--user-data-dir` / `--extensions-dir`（本轮使用全新 profile） |
| VSIX | 32 files / 114.74 KB（本地验收构建；同一提交 CI 打包 32 files / 114.6 KB）；SHA-256 `C0E1C2D0E815DFED8F4B6A9B05A8D887EB0F29C7F824467A3AD5090DFE43626D` |
| 用户自己的 DSH Desktop | 验收期间保持运行、未被触碰 |

> Windows 路径长度说明：本分支位于深层 worktree，受管实例的 DSH profile staging
> （`mkdtemp`）会触发 `ENAMETOOLONG`。因此验收在短路径**真实副本** `C:\dsh-ui` 中执行
> （驱动 `acceptance.cjs` 支持 `ACCEPT_REPO` 覆盖），但**被测扩展/VSIX、驱动代码与仓库
> 内容完全一致**（VSIX 从该副本构建后安装，源码与提交树逐文件同步）。这是环境路径限制，
> 不是产品缺陷。本轮同时清理了被强制终止的验收窗口遗留的 Electron 单实例锁，避免旧 profile
> 锁让新窗口在 CDP 就绪前退出。

## 2. 驱动

- `vscode-extension/test/gui/acceptance.cjs`（工具卡片验收、`fontToggle`、`nonce` 步骤；
  第二轮把 nonce 负向/正向探针改为派发真实 `message` 事件，并新增 clear 的四条断言；
  本轮 `nonce` 步骤扩展到 **13 条**（历史 3 → 6 → 13）：真实读取 `location.ancestorOrigins[0]` 并与
  shell origin 对比，覆盖 apply 的缺失/空/错误 `parentOrigin`、clear 的错误/伪造 origin、无 nonce
  与正确组合；clear 的缺失/空 `parentOrigin` 由单测共享 gate 覆盖）
- `vscode-extension/test/gui/tool-evidence.cjs`（纯判定模块：只有同一条
  `[data-tool=read][data-state=ok]` 行且该行结果文本含 sentinel 才算 PASS；`error`/`stopped`、
  输入路径、label、其他工具行都不算）
- `vscode-extension/test/gui/cdp.cjs`（复用既有 workbench / Webview / DSH frame CDP 访问）

驱动只做用户级动作：Command Palette 输入、改 settings.json、真实点击 composer/菜单、
真实键入并发送 agent 消息、真实切换 VS Code 主题。断言读取：

- DSH 文档：`getComputedStyle` 的 `--dsw-*`、`--dsh-*-font-*`、`data-ds-dark-theme`、
  `data-ds-theme-source`、`window.__dshTheme` 的 mode/state、`location.ancestorOrigins`；
- DSH 工具 DOM：`[data-chat-call-id]`、`[data-tool][data-state]`、`[data-approval-key]`；
- Webview shell：`#frame`、`.overlay`、`getComputedStyle(body)`、`location.origin`；
- 扩展输出通道与 `skillStudio.dshChatDiagnostics` 报告。

`nonce` 步骤的负向探针**不经过** `window.__dshTheme.apply()` 这类同文档诊断入口，而是用
`window.dispatchEvent(new MessageEvent("message", { source: window.parent, ... }))` 触发
companion 的真实 listener → 浏览器祖先 origin 锚点 → envelope 校验链；正确 nonce 只在求值
表达式内部读取，不返回、不写日志、不写入证据。探针会显式构造“声明 origin 与合成 event origin
一致、但与真实 `location.ancestorOrigins[0]` 不一致”的自洽伪造，验证拒绝依据不是发送方自述。

复现命令（短路径副本；本轮实际执行的步骤）：

```powershell
cd C:\dsh-ui\vscode-extension
$env:ELECTRON_RUN_AS_NODE=$null; $env:CDP_PORT="9434"; $env:ACCEPT_REPO="C:\dsh-ui"
node test/gui/acceptance.cjs launch
node test/gui/acceptance.cjs preflight
node test/gui/acceptance.cjs themeLight
node test/gui/acceptance.cjs chatOpen
node test/gui/acceptance.cjs bridge
node test/gui/acceptance.cjs panelGeometry
node test/gui/acceptance.cjs themeDark
node test/gui/acceptance.cjs fontSize
node test/gui/acceptance.cjs fontToggle
node test/gui/acceptance.cjs highContrast
node test/gui/acceptance.cjs themeToolCard
node test/gui/acceptance.cjs narrow
node test/gui/acceptance.cjs layout
node test/gui/acceptance.cjs diagnostics
node test/gui/acceptance.cjs nonce
node test/gui/acceptance.cjs themeSwitch
node test/gui/acceptance.cjs themeHighContrast
node test/gui/acceptance.cjs stop
```

单步运行写 `rerun-<step>.json`；`all` 写 `results.json`。

## 3. 必选截图

| 需求 | 文件 | 说明 | 结果 |
|---|---|---|---|
| SKILL Studio Light + 空白 Chat | `gui/theme-01-light-empty-chat.png` | 新会话空态、品牌 Composer、发送按钮 | PASS |
| SKILL Studio Light + 输入框及发送按钮 | `gui/theme-02-light-composer-send.png` | 有草稿时发送键启用且为品牌填充（`rgb(8,126,114)`） | PASS |
| SKILL Studio Light + 完整对话 | `gui/theme-03-light-conversation.png` | 真实 agent 回复 `BRAND_7` | PASS（本轮未重跑，文件保留） |
| SKILL Studio Light + 菜单/弹层 | `gui/theme-04-light-menu.png` | 模型选择菜单，`specific-menu` 中性表面 | PASS（本轮未重跑，文件保留） |
| 其他 VS Code 浅色主题 + DSH | `gui/theme-05-other-vscode-light.png` | `Default Light Modern`：base 跟随、品牌保持 `#087E72` | PASS（本轮未重跑，文件保留） |
| 实时切换前 | `gui/theme-06-switch-before-light.png` | SKILL Studio Light + 完整对话 | PASS（本轮重跑） |
| 实时切换后 / Dark | `gui/theme-07-switch-after-dark.png` | 同一文档切 Dark：品牌 `#2FB39C`、画布 `#15171b` | PASS（本轮重跑） |
| High Contrast + DSH | `gui/theme-08-high-contrast.png` | 纯黑画布/白字/对比边框，品牌不强制 | PASS（本轮重跑） |
| 字体关闭（P2-01/02） | `gui/05b-font-toggle-off.png` | followFontSize 关闭后回到 DSH 自身 14px/11px | PASS（本轮重跑） |
| 工具调用卡片（P2-05/P2-09） | `gui/theme-10-light-tool-card.png` | 真实 Read 工具卡片；Code block 内含只存在于文件中的 sentinel；判定要求同一条 `read/ok` 行 | PASS（本轮重跑） |
| 审批卡片 | `gui/theme-09-approval-card.png` | 仅在真实审批出现时生成；本场景 read 未触发审批 | N/A（未触发，不宣称已验证） |

## 4. 诊断与数据

| 文件 | 内容 |
|---|---|
| `gui/diagnostics.json` | `channel=official-override-tokens`、`applied=88`、`dropped=0`、`refused=null`、`ok=true`、`nonceConfigured=true`、`nonceSource=index-inject`、`highContrastFallback` |
| `gui/nonce.json` | bridge state（`nonceConfigured=true`/`nonceSource=index-inject`）；**真实浏览器事实**：`location.ancestorOrigins[0]` 存在、等于 shell origin、且不同于 DSH frame origin；apply 无 nonce → `refused="nonce"`；apply 缺失/空/错误 `parentOrigin` → `refused="origin"`；声明与 event origin 自洽但与祖先 origin 不一致 → `refused="origin"`；clear 无 nonce → `refused="nonce"`；clear 错误/伪造 origin → `refused="origin"`；正确 nonce + 浏览器祖先 origin 的 clear → `strategy="none"`、`applied=0`；真实 shell push 恢复 `ok=true, applied=88`。**文件不含 nonce 值** |
| `gui/font-toggle.json` | on=13/16/13、off=14/11/13、再 on=13/16/13、再 off=14/11/13 |
| `gui/theme-tool-card.json` | `verdict=PASS`、`toolRows=[read/ok]`、`matchedCallId`（= ok read 行）、`readRowCount=1`、`okReadRowCount=1`、`rejectedReadStates=[]`、`expandedCallIds` |
| `gui/bridge-light.json` | Light 计算值 + bridge state（`applied=88`、`contractVersion=2.0`、`mode=managed`） |
| `gui/state-dark.json` | Dark 计算值 |
| `gui/state-high-contrast.json` | High Contrast 计算值（含 HC fallback 行为） |
| `gui/theme-composer-light.json` | 品牌/中性/Hover/Focus/发送键/菜单实测值（本轮未重跑，保留） |
| `gui/theme-other-light.json` | 其他浅色主题下的品牌与 base 对照（本轮未重跑，保留） |
| `gui/theme-switch.json` | 切换前后品牌、画布、同一 `timeOrigin` |
| `gui/theme-high-contrast.json` | HC 下 base/品牌/焦点实测值 |
| `gui/theme-conversation.txt` | 真实 agent 轮 transcript 末尾（本轮未重跑，保留） |
| `gui/rerun-*.json` | 每步断言记录（本轮 16 个步骤复跑 54 条；未重跑的 4 个步骤保留 8 条） |

## 5. 结果汇总

### 5.1 本轮复跑（2026-12-09 10:16–10:20，全新隔离 profile + 本轮 VSIX）

| 步骤 | 结果 |
|---|---|
| preflight | **5/5** |
| themeLight | **1/1** |
| chatOpen | **3/3** |
| bridge | **6/6** |
| panelGeometry | **4/4** |
| themeDark | **2/2** |
| fontSize | **2/2** |
| fontToggle | **5/5** |
| highContrast | **1/1** |
| themeToolCard | **1/1** |
| narrow | **3/3** |
| layout | **3/3** |
| diagnostics | **3/3** |
| nonce（browser-anchored origin + apply/clear envelope） | **13/13** |
| themeSwitch | **1/1** |
| themeHighContrast | **1/1** |
| **本轮合计** | **54/54 PASS** |

### 5.2 保留证据（本轮未重跑，文件保留）

| 步骤 | 结果 |
|---|---|
| themeComposer | **5/5** |
| themeConversation | **1/1** |
| themeMenu | **1/1** |
| themeOtherLight | **1/1** |
| **保留合计** | **8/8（证据保留）** |

关键证据：

- **P3-02（本轮新增）**：真实 Chromium 环境中，DSH frame 的 `location.ancestorOrigins[0]` 为
  `vscode-webview://13st3151…`，与 shell 文档 `location.origin` 完全一致、且不等于 DSH frame
  自身的 `http://127.0.0.1:…` origin；`nonce` 步骤的 13 条断言证明 apply/clear 共用浏览器祖先
  origin + nonce 门：apply 缺失/空/错误 `parentOrigin`、clear 错误/伪造 origin 与无 nonce 均被
  拒绝（clear 缺失/空 `parentOrigin` 由单测共享 gate 覆盖），拒绝时
  revision/applied/strategy/brand/presenter 全部不变，正确 nonce + 正确祖先 origin 才撤层；
  随后真实 shell push 恢复 `ok=true, applied=88`。
- **P2-01/02**：`fontToggle` 关闭后 text/code 回到 DSH presenter 的 `14px/11px`，terminal 恒
  `13px`；再次开启回到 `13px/16px`；第二次关闭结果与第一次完全一致（幂等）。
- **P2-03**：Default High Contrast 下 `brandPrimary=#000000`、`focus=#f38518`；bridge 事件
  记录 `highContrast:true` 与 6 个 `hcFallbackTokens`，证明缺失 probe id 时走 HC 语义
  fallback 并输出诊断，而不是回退普通 palette。
- **P2-04**：`suppressedExtraTokens=[]`（本场景未配置 extraTokens）；单测覆盖 HC 下覆盖被抑制。
- **P2-05/P2-09**：工具行是真实 `[data-chat-call-id]`/`[data-tool=read][data-state=ok]`；
  `matchedCallId=call_7e38b2e0b66d4006910e708a` 与唯一 ok read 行一致，sentinel 只存在于
  workspace 文件、prompt 中不存在；`rejectedReadStates=[]`。判定由 `test/gui/tool-evidence.cjs`
  纯函数给出，`error`/`stopped`、路径、label、其他工具行都不可能 PASS（负向单测覆盖）。
- **P2-06/P2-07**：`nonceConfigured=true`、`nonceSource=index-inject`；真实 `message` 事件
  （`source=window.parent`）测试：apply/clear 无 nonce 均 `refused="nonce"` 且状态不变；
  错误 origin 均 `refused="origin"`；正确组合才撤层；nonce 值不进入证据/日志/URL。
- **P2-08**：nonce 由 `crypto.getRandomValues`（32 字节 hex，64 字符）生成；单测断言
  `Math.random` 零调用、无 CSPRNG 时 fail-closed、64 次生成不重复。

## 6. 剩余问题

1. **审批卡片未触发**：本场景 read 在该权限下不需要审批，因此没有审批卡片截图；驱动已按
   `[data-approval-key]` 实现真实检测/点击分支，但本报告不宣称审批卡片已验证。
2. **PR #18 extension-host reload 恢复仍阻塞整个 stacked PR 链**：属于 base
   `feat/vscode-ui-round` 的独立问题，本轮不修改、不绕过、不宣称已解决。
3. **DSH 空会话 hero 文案 `Into the Unknown`** 是上游 locale 字符串
   （`dsh-client-ui-conversation/src/client/locales.ts` → `hero.headline`），Theme API 不覆盖
   文案；改它需要上游修改或独立 locale/copy 插件。
4. **独立安装/发布未实现**：本轮只保证 standalone 默认品牌代码路径可运行（单元测试覆盖），
   不做独立安装器/独立版本/发布（见 `docs/design/02-dsh-theme-productization.md`）。
5. **独立复核**：本轮由实现者提供实现与证据；独立复核与整合复核结论单独记录在 PR #21
   Conversation（由独立上下文复核者执行，不是实现者的自我宣称），不提交 GitHub APPROVE，
   PR 保持 OPEN / Draft。
