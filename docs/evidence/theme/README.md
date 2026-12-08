# 0.4.0 主题整改 · 真实 GUI 验收证据

本目录是 2026-12-08 在 **真实 VS Code Desktop + 受管 DSH** 环境完成的主题整改验收证据，
包含两轮行内评审意见整改后的复测：第一轮六条 P2（字体生命周期、HC fallback、extraTokens
优先级、工具卡片、nonce 通道），第二轮四条新增意见（P2-07 clear nonce、P2-08 CSPRNG、
P2-09 工具卡片收紧、P3-01 文档边界）。不是单元测试截图，也不是静态页面：所有断言读取
运行中的 DSH 文档、Webview shell、扩展输出通道和隔离 Profile 里的实例记录。

## 1. 环境与构建

| 项 | 值 |
|---|---|
| 时间 | 2026-12-08（第一轮 18:2x；本轮复跑 19:36–19:43 Asia/Shanghai） |
| 代码 | 分支 `feat/theme-remediation`，Draft PR #21（base `feat/vscode-ui-round`） |
| OS | Windows 11 x64 |
| VS Code Desktop | `1.149.0`（`fd90a6deb021003d28f232fd2199a70348aa3d28`，Electron 43.8.13） |
| DSH | `0.2.2-rc.5`（`9c2670d3bce5275e0d1610272958121af87787bb`） |
| 扩展 | `odango-chan.skill-studio 0.4.0`，由本轮 VSIX 安装到隔离 `--user-data-dir` / `--extensions-dir`（本轮使用全新 profile） |
| VSIX | 32 files / 113.81 KB；SHA-256 `58839BDB2E0B9B25B6837F0E2DB844374E09211DC4F3FAA864B97F46AD1AFFB3` |
| 用户自己的 DSH Desktop | 验收期间保持运行、未被触碰 |

> Windows 路径长度说明：本分支位于深层 worktree，受管实例的 DSH profile staging
> （`mkdtemp`）会触发 `ENAMETOOLONG`。因此验收在短路径**真实副本** `C:\dsh-ui` 中执行
> （驱动 `acceptance.cjs` 支持 `ACCEPT_REPO` 覆盖），但**被测扩展/VSIX、驱动代码与仓库
> 内容完全一致**（VSIX 从仓库构建后安装）。这是环境路径限制，不是产品缺陷。

## 2. 驱动

- `vscode-extension/test/gui/acceptance.cjs`（工具卡片验收、`fontToggle`、`nonce` 步骤；
  第二轮把 nonce 负向/正向探针改为派发真实 `message` 事件，并新增 clear 的四条断言）
- `vscode-extension/test/gui/tool-evidence.cjs`（本轮新增的纯判定模块：只有同一条
  `[data-tool=read][data-state=ok]` 行且该行结果文本含 sentinel 才算 PASS；`error`/`stopped`、
  输入路径、label、其他工具行都不算）
- `vscode-extension/test/gui/cdp.cjs`（复用既有 workbench / Webview / DSH frame CDP 访问）

驱动只做用户级动作：Command Palette 输入、改 settings.json、真实点击 composer/菜单、
真实键入并发送 agent 消息、真实切换 VS Code 主题。断言读取：

- DSH 文档：`getComputedStyle` 的 `--dsw-*`、`--dsh-*-font-*`、`data-ds-dark-theme`、
  `data-ds-theme-source`、`window.__dshTheme` 的 mode/state；
- DSH 工具 DOM：`[data-chat-call-id]`、`[data-tool][data-state]`、`[data-approval-key]`；
- Webview shell：`#frame`、`.overlay`、`getComputedStyle(body)`；
- 扩展输出通道与 `skillStudio.dshChatDiagnostics` 报告。

`nonce` 步骤的负向探针**不经过** `window.__dshTheme.apply()` 这类同文档诊断入口，而是用
`window.dispatchEvent(new MessageEvent("message", { source: window.parent, ... }))` 触发
companion 的真实 listener → origin → envelope 校验链；正确 nonce 只在求值表达式内部读取，
不返回、不写日志、不写入证据。

复现命令（短路径副本）：

```powershell
cd C:\dsh-ui\vscode-extension
$env:CDP_PORT="9434"; $env:ACCEPT_REPO="C:\dsh-ui"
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
node test/gui/acceptance.cjs themeComposer
node test/gui/acceptance.cjs themeConversation
node test/gui/acceptance.cjs themeMenu
node test/gui/acceptance.cjs themeOtherLight
node test/gui/acceptance.cjs themeSwitch
node test/gui/acceptance.cjs themeHighContrast
node test/gui/acceptance.cjs themeToolCard
node test/gui/acceptance.cjs narrow
node test/gui/acceptance.cjs layout
node test/gui/acceptance.cjs diagnostics
node test/gui/acceptance.cjs nonce
node test/gui/acceptance.cjs stop
```

单步运行写 `rerun-<step>.json`；`all` 写 `results.json`。

## 3. 必选截图

| 需求 | 文件 | 说明 | 结果 |
|---|---|---|---|
| SKILL Studio Light + 空白 Chat | `gui/theme-01-light-empty-chat.png` | 新会话空态、品牌 Composer、发送按钮 | PASS |
| SKILL Studio Light + 输入框及发送按钮 | `gui/theme-02-light-composer-send.png` | 有草稿时发送键启用且为品牌填充（`rgb(8,126,114)`） | PASS |
| SKILL Studio Light + 完整对话 | `gui/theme-03-light-conversation.png` | 真实 agent 回复 `BRAND_7` | PASS |
| SKILL Studio Light + 菜单/弹层 | `gui/theme-04-light-menu.png` | 模型选择菜单，`specific-menu` 中性表面 | PASS |
| 其他 VS Code 浅色主题 + DSH | `gui/theme-05-other-vscode-light.png` | `Default Light Modern`：base 跟随、品牌保持 `#087E72` | PASS |
| 实时切换前 | `gui/theme-06-switch-before-light.png` | SKILL Studio Light + 完整对话 | PASS |
| 实时切换后 / Dark | `gui/theme-07-switch-after-dark.png` | 同一文档切 Dark：品牌 `#2FB39C`、画布 `#15171b` | PASS |
| High Contrast + DSH | `gui/theme-08-high-contrast.png` | 纯黑画布/白字/对比边框，品牌不强制 | PASS |
| 字体关闭（P2-01/02） | `gui/05b-font-toggle-off.png` | followFontSize 关闭后回到 DSH 自身 14px/11px | PASS |
| 工具调用卡片（P2-05/P2-09） | `gui/theme-10-light-tool-card.png` | 真实 Read 工具卡片；Code block 内含只存在于文件中的 sentinel；判定要求同一条 `read/ok` 行 | PASS |
| 审批卡片 | `gui/theme-09-approval-card.png` | 仅在真实审批出现时生成；本场景 read 未触发审批 | N/A（未触发，不宣称已验证） |

## 4. 诊断与数据

| 文件 | 内容 |
|---|---|
| `gui/diagnostics.json` | `channel=official-override-tokens`、`applied=88`、`dropped=0`、`refused=null`、`ok=true`、`nonceConfigured=true`、`nonceSource=index-inject`、`highContrastFallback` |
| `gui/nonce.json` | bridge state（`nonceConfigured=true`/`nonceSource=index-inject`）；apply 无 nonce → `refused="nonce"` 且 revision 不前进；clear 无 nonce → `refused="nonce"` 且 applied/strategy/brand 不变；clear 正确 nonce + 错误 origin → `refused="origin"`；clear 正确 nonce + origin → `strategy="none"`、`applied=0`；真实 shell push 恢复 `ok=true, applied=88`。**文件不含 nonce 值** |
| `gui/font-toggle.json` | on=13/16/13、off=14/11/13、再 on=13/16/13、再 off=14/11/13 |
| `gui/theme-tool-card.json` | `verdict=PASS`、`toolRows=[read/ok]`、`matchedCallId`（= ok read 行）、`readRowCount=1`、`okReadRowCount=1`、`rejectedReadStates=[]`、`expandedCallIds`；不再记录 `sentinelInToolRow`/`pathInToolRow` 这类可被路径命中的成功字段 |
| `gui/bridge-light.json` | Light 计算值 + bridge state（`applied=88`、`contractVersion=2.0`、`mode=managed`） |
| `gui/state-dark.json` | Dark 计算值 |
| `gui/state-high-contrast.json` | High Contrast 计算值（含 HC fallback 行为） |
| `gui/theme-composer-light.json` | 品牌/中性/Hover/Focus/发送键/菜单实测值 |
| `gui/theme-other-light.json` | 其他浅色主题下的品牌与 base 对照 |
| `gui/theme-switch.json` | 切换前后品牌、画布、同一 `timeOrigin` |
| `gui/theme-high-contrast.json` | HC 下 base/品牌/焦点实测值 |
| `gui/theme-conversation.txt` | 真实 agent 轮 transcript 末尾 |
| `gui/rerun-*.json` | 每步断言记录（本轮复跑 32 条；上一轮保留 20 条，合计 52 条） |

## 5. 结果汇总

### 5.1 本轮复跑（2026-12-08 19:36–19:43，全新隔离 profile）

| 步骤 | 结果 |
|---|---|
| preflight | **5/5** |
| themeLight | **1/1** |
| bridge | **6/6** |
| fontSize | **2/2** |
| fontToggle | **5/5** |
| highContrast | **1/1** |
| themeHighContrast | **1/1** |
| themeSwitch | **1/1** |
| themeToolCard | **1/1** |
| nonce（apply + clear envelope） | **6/6** |
| diagnostics | **3/3** |
| **本轮合计** | **32/32 PASS** |

### 5.2 上一轮保留证据（本轮未重跑，文件保留）

| 步骤 | 结果 |
|---|---|
| chatOpen | **3/3** |
| panelGeometry | **4/4** |
| themeDark | **2/2** |
| themeComposer | **5/5** |
| themeConversation | **1/1** |
| themeMenu | **1/1** |
| themeOtherLight | **1/1** |
| narrow | **3/3** |
| layout | **3/3** |
| **保留合计** | **20/20（证据保留）** |

关键证据：

- **P2-01/02**：`fontToggle` 关闭后 text/code 回到 DSH presenter 的 `14px/11px`，terminal 恒
  `13px`；再次开启回到 `13px/16px`；第二次关闭结果与第一次完全一致（幂等）。
- **P2-03**：Default High Contrast 下 `brandPrimary=#000000`、`focus=#f38518`；bridge 事件
  记录 `highContrast:true` 与 6 个 `hcFallbackTokens`，证明缺失 probe id 时走 HC 语义
  fallback 并输出诊断，而不是回退普通 palette。
- **P2-04**：`suppressedExtraTokens=[]`（本场景未配置 extraTokens）；单测覆盖 HC 下覆盖被抑制。
- **P2-05/P2-09**：工具行是真实 `[data-chat-call-id]`/`[data-tool=read][data-state=ok]`；
  `matchedCallId=call_84880dd7ca3f4cf4af13f965` 与唯一 ok read 行一致，sentinel
  `SKILL_STUDIO_TOOL_SENTINEL_mxemqvmf_p68pm8cy` 只存在于 workspace 文件、prompt 中不存在；
  `rejectedReadStates=[]`。判定由 `test/gui/tool-evidence.cjs` 纯函数给出，`error`/`stopped`、
  路径、label、其他工具行都不可能 PASS（负向单测覆盖）。
- **P2-06/P2-07**：`nonceConfigured=true`、`nonceSource=index-inject`；真实 `message` 事件
  （`source=window.parent`）测试：apply 无 nonce → `refused="nonce"` 且 revision 不前进；
  **clear 无 nonce → `refused="nonce"` 且 applied/strategy/brand 不变**；clear 正确 nonce 但
  错误 origin → `refused="origin"`；clear 正确 nonce + origin → layer 撤除；随后真实 shell push
  仍 `ok=true, applied=88`。nonce 值不进入证据/日志/URL。
- **P2-08**：nonce 由 `crypto.getRandomValues`（32 字节 hex，64 字符）生成；单测断言
  `Math.random` 零调用、无 CSPRNG 时 fail-closed、64 次生成不重复。

## 6. 剩余问题

1. **审批卡片未触发**：本场景 read 在该权限下不需要审批，因此没有审批卡片截图；驱动已按
   `[data-approval-key]` 实现真实检测/点击分支，但本报告不宣称审批卡片已验证。
2. **独立复核仍由外部评审者完成**：本轮只实施整改并提交证据，不自行宣布独立复核通过，
   也未提交 GitHub APPROVE；PR #21 保持 OPEN / Draft。
3. **DSH 空会话 hero 文案 `Into the Unknown`** 是上游 locale 字符串
   （`dsh-client-ui-conversation/src/client/locales.ts` → `hero.headline`），Theme API 不覆盖
   文案；改它需要上游修改或独立 locale/copy 插件。
4. **独立安装/发布未实现**：本轮只保证 standalone 默认品牌代码路径可运行（单元测试覆盖），
   不做独立安装器/独立版本/发布（见 `docs/design/02-dsh-theme-productization.md`）。
