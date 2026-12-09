# 0.4.0 主题体系整改报告（DSH Chat）· 三轮评审整改

- 基线：`feat/vscode-ui-round` @ `ce41386`（PR #18 / 0.4.0 UI 收敛）
- 分支：`feat/theme-remediation`；Draft PR #21（base `feat/vscode-ui-round`，保持 OPEN / Draft）
- 评审基线：第一轮 Head `9f47fc09291a1ee13aa07af74c32415ff5f815fb`（六条 P2）；第二轮 Head `08f6575cf4dabcab96434e00ded6a2cfa8974f48`（P2-07/08/09 + P3-01）；第三轮 Head `5415fbb9e20b521956214cf7e7ad05608b424a68`（P3 复核）→ 本轮 P3-02/P3-03 收尾提交
- 日期：2026-12-08（前两轮）；2026-12-09（P3 收尾）
- 关联：Issue #19（DSH Theme 独立化方向，仅记录边界，本轮不做产品化拆分）

## 1. 结论先行

三轮共十二条行内评审/复核意见**全部按实现修复**，没有用「只改测试」或「只改文档」的方式绕过：

| 项目 | 结果 | 关键证据 |
|---|---|---|
| P2-01 字体开关关闭后恢复原值 | **PASS** | 单测 5 条 + GUI `fontToggle` 5/5（关闭后回到 DSH presenter 的 14px/11px） |
| P2-02 cleanup 字体所有权 | **PASS** | 单测 6 条（standalone/managed dispose、双 dispose、terminal 不变）+ GUI 同一生命周期 |
| P2-03 High Contrast 专用 fallback | **PASS** | 单测 4 条 + GUI High Contrast（品牌 `#000000`、焦点 `#f38518`、fallback 诊断 6 项） |
| P2-04 extraTokens 不得覆盖 HC | **PASS** | 单测 3 条 + shell/contract 双向 parity + 设计文档统一优先级 |
| P2-05 工具卡片 GUI 假阳性 | **PASS** | 真实 `[data-chat-call-id]`/`[data-tool=read][data-state=ok]` + 仅存在于文件中的 sentinel + 截图；第二轮进一步收紧 |
| P2-06 nonce 实际未启用 | **PASS** | 官方 `webserver/index-inject` 通道；GUI `nonceConfigured=true`/`nonceSource=index-inject`；无 nonce 消息被拒绝 |
| P2-07 clear 绕过 nonce 校验 | **PASS** | 统一 `validateEnvelope` 在 apply 与 clear 前共用；managed 无 nonce fail-closed；GUI clear 无 nonce/错误 origin 被拒绝且主题不变 |
| P2-08 nonce 生成非 CSPRNG | **PASS** | `diagnostics.js` 改用 `crypto.getRandomValues`（32 字节 hex）；单测断言 `Math.random` 零调用、无 CSPRNG fail-closed、多次不重复 |
| P2-09 工具卡片验收仍有 false positive | **PASS** | 纯判定模块 `test/gui/tool-evidence.cjs`：只认同一条 `read/ok` 行的结果 sentinel；10 条负向/正向单测；GUI 重新运行 PASS |
| P3-01 Theme Application 文档矛盾 | **PASS** | 设计文档区分「颜色主题 = 官方 overrideTokens」与「字体/presenter 受限例外」，README 与 shell 注释同步 |
| P3-02 parentOrigin 信任边界 | **PASS** | 浏览器 `location.ancestorOrigins[0]` 锚点 + 声明必须匹配；缺失/空/错误/自洽伪造均 fail-closed；单测 +8、GUI `nonce` 13/13（真实 Chromium 事实） |
| P3-03 PR #21 描述刷新 | **PASS** | 按本轮真实 Head、CI、GUI、VSIX SHA 重写 PR 正文，删除第一轮旧 Head/旧统计 |

- 自动化：**124/124**（appearance 101 + transport 13 + tool-evidence 10）；`test:web` 10 passing；`test:desktop` 8 passing；build/check PASS；VSIX 32 files / 114.74 KB。
- 真实 GUI：本轮复跑 **54/54** 断言 PASS（16 个步骤，VS Code 1.149.0 + DSH 0.2.2-rc.5，全新隔离 profile，VSIX SHA-256 `C0E1C2D0E815DFED8F4B6A9B05A8D887EB0F29C7F824467A3AD5090DFE43626D`）；未重跑的 4 个步骤保留 8/8 证据。`nonce` 步骤断言规模为 3（第一轮）→ 6（第二轮）→ 13（本轮 P3-02 追加 7 条）。
- **独立复核状态**：实现者不自行宣布复核通过；本轮由独立上下文复核者对新 Head 做代码复核与整合复核，结论记录在 PR #21 Conversation。不提交 GitHub APPROVE，PR #21 保持 OPEN / Draft。
- **继承阻塞**：PR #18 的 Extension Host Reload 恢复问题仍未解决，整个 stacked PR 链不因 PR #21 改动而具备合入条件。

## 2. 第一轮六条 P2 整改明细

### 2.1 P2-01 / P2-02：统一字体所有权生命周期

**问题（评审原文）**：`followFontSize: true → false` 发送 `fonts: null` 但 `applyFonts` 直接返回，旧字体变量残留；cleanup 无条件删除 text/code/terminal 全部字体变量，会删掉 DSH ThemePresenter 自己的值，standalone dispose 也会误删。

**根因（比评审描述更深一层）**：除 companion 的 `applyFonts` 之外，**live 路径从未把 `followFontSize` 发给 shell**——`view.js` 的 `pushTheme()` 只发送 editor font / extraTokens，shell 用的是渲染时的 `THEME.followFontSize` 常量。因此只修 companion 仍然收不到 `fonts: null`。

**实现**：
- `client.template.js`：新增 `fontOwnership: Map<property, {existed, value, priority}>`。
  - 首次写入某属性前用 `getPropertyValue` / `getPropertyPriority` 快照原值、priority、是否存在；
  - `applyFonts()` 先算出本次 payload 的 desired 集合；不再被覆盖的角色**恢复原值**（原本不存在则 remove），其余写入；
  - `restoreFonts()` 是唯一清理路径：`fonts: null`、`clearTheme()`、插件 dispose 全部调用它；第二次调用为空操作（幂等）；
  - 只恢复 Companion 真正写过的属性；terminal 变量从未写入 → 永远不在 map 中。
- `chat/shell.js`：`followFontSize` 改为可变 live 值，host 每次 push 都更新；`buildPayload()` 用它决定 `fonts: null`。
- `chat/view.js`：`pushTheme()` 的 host→shell 消息携带 `followFontSize: this.followFontSize()`。
- 未新增第二套清理逻辑；P2-01 与 P2-02 共用同一 map/restore 实现。

**测试（`test/unit/appearance.cjs`，真实执行 VM 中的 `client.js`）**：
- 原本不存在 → 应用后关闭 → 属性重新不存在；
- 原本存在（DSH presenter 的 13px/14px/family）→ 关闭 → **原值逐字节恢复**，不是删除；
- 原值 `!important` → 恢复后 priority 保留；
- 连续 15→17→20px → 关闭 → 恢复最初的 13px（不会把 bridge 自己写的值当原值）；
- 无关样式（`--dsw-alias-bg-base`、`color`）与 terminal 变量全程不变；
- standalone dispose、managed dispose、双 dispose、未 apply 即 dispose；
- shell 运行时：host 发 `followFontSize:false` → 下一个 payload `fonts:null`；再开 → 恢复字体。

**真实 GUI（`gui/font-toggle.json`，`fontToggle` 5/5）**：

| 状态 | text | code | terminal |
|---|---|---|---|
| followFontSize on（editor.fontSize=20） | 13px | **16px** | 13px |
| off | **14px** | **11px** | 13px |
| on 再开 | 13px | 16px | 13px |
| off 第二次 | 14px | 11px | 13px |

off 后的 `14px/11px` 正是 DSH `theme-settings.ts` 的 presenter 默认值（text 14 / code 11 / terminal 13），证明是「恢复」而不是「删除」；terminal 恒为 13px。

### 2.2 P2-03：High Contrast 专用语义 fallback

**问题**：HC 下缺少 VS Code color id 时仍回退普通 Light/Dark palette（如 `state-success-primary` 回退品牌 accent，border/surface 回退普通色）。

**实现（`contract.cjs` + `shell.js` 同步镜像）**：
- 新增 `highContrastFallbackTones(colors, dark)`：
  - 文本语义（foreground/secondary/tertiary/onColor）→ 宿主 `contrastForeground`（若存在，向前兼容）→ `foreground` → `editor.foreground` → 方案安全值（HC dark `#FFFFFF` / HC light `#000000`）；
  - `border` → `contrastBorder` → `contrastActiveBorder` → `focusBorder` → `panel.border` → 文本色；
  - `accent` → `focusBorder` → `contrastActiveBorder` → `contrastBorder` → 文本色（**永不使用品牌 accent**）；
  - 表面（canvas/surface/raised）→ `editor.background` → 方案安全背景。
- 规则新增可选 `hcFallback` 语义覆盖：`state-success-primary` 在 HC 缺失 success probe 时使用 **contrast text**，而不是 focus 橙/品牌绿。
- `resolveRule` 在 HC 下：先按 `hc + ids` 取宿主真实值；全部缺失才用 HC fallback，并标记 `source: "hc-fallback"`。
- `resolveOverrides` 输出诊断：`highContrast.fallback.{used,tokens}`、`missingProbeIds`、`managedTokens`；extension 侧把 shell 实测的 `hcFallbackTokens`/`suppressedExtraTokens` 记入 Output Channel 与 `themeSync.highContrastFallback`。
- **VS Code 1.149.0 事实核查**：该版本没有 `contrastForeground` color id（在 workbench 源码中检索为 0 次）；真实 HC 主题通过 `foreground`/`editor.foreground` 提供最大对比文本色。`contrastForeground` 仅作为可选首选保留，缺失时不会伪造。

**测试**：完整 HC 主题 0 fallback；稀疏 HC（只有 background+foreground）全部语义 token 走 HC fallback 且**品牌 palette 零泄漏**；自定义 HC（contrastBorder/ActiveBorder）；HC Light 方案安全值；success/border/surface/text 语义分组不同。

**真实 GUI**：Default High Contrast 下 `brandPrimary=#000000`、`borderL1=#6fc3df`、`focus=#f38518`；`bridgeEvent` 记录 `highContrast:true`、`hcFallbackTokens` 6 项（该内置 HC 主题确实缺少这些 probe id），说明 fallback 与诊断在真实运行中生效。

### 2.3 P2-04：extraTokens 与 High Contrast 的统一优先级

**问题**：代码在 HC 规则之后合并 extraTokens，用户配置可覆盖 HC；文档与 contract 头注释对优先级描述矛盾。

**决策**：**High Contrast 可访问性最高。**

统一优先级（实现、测试、文档一致）：
1. High Contrast 规则拥有全部 88 条映射 Token 的决定权（含 HC fallback）；
2. 普通路径：brand/neutral + context；
3. `extraTokens`：普通 Light/Dark 下最后应用并覆盖；
4. HC 下 extraTokens **只能扩展 HC 未管理的 DSH Token**；试图覆盖 HC 管理 Token 的条目被拒绝并计入 `extra.suppressedByHighContrast`。

**实现/文档**：`contract.cjs` 新增 `HC_MANAGED_TOKENS` 与 suppression 诊断；`shell.js` 同步同一逻辑；`docs/design/02` §2.3、`docs/design/03` 优先级章节重写；contract 头注释同步。

**测试**：HC 下 extra 覆盖 brand/border/surface 均不生效且被报告；非受管 Token（`--dsw-alias-chart-messages`）仍可扩展；普通 Light/Dark 覆盖行为不变；shell 与 contract 对同一输入输出完全一致。

### 2.4 P2-05：工具卡片验收假阳性

**问题**：`hasToolDone` 扫描整个 `document.body.innerText` 查找 `TOOLDONE`，而该字符串就在用户 prompt 里；证据 `toolRows=[]` 仍记 PASS。

**实现（`test/gui/acceptance.cjs`）**：
- 删除整页文本 sentinel 扫描。改为读取 DSH 真实工具 DOM：
  - 每个工具调用是 `[data-chat-call-id]` 行；工具视图根节点带 `data-tool` / `data-state`（来自 `dsh-client-ui-tool` 的 `ToolRow.tsx`）；用户消息没有这些属性；
  - 用 `textContent`（不是 `innerText`）读取，避免虚拟化/离屏行返回空串；
  - 展开行后读取真实工具结果 body；
  - 审批卡片单独用 `[data-approval-key]` 检测，出现时真实点击卡片内按钮并单独记录；
  - 超时不再 PASS：写 `verdict: "NOT_VERIFIED"`。
- sentinel 只写进 workspace 文件，**prompt 只含文件路径，不含 sentinel 内容**；由于 DSH agent session 的 workspace 由 DSH profile 配置（与 VS Code 文件夹可能不同），prompt 使用 harness 控制的绝对路径。

**真实 GUI（`gui/theme-tool-card.json` + `theme-10-light-tool-card.png`）**：
- `toolRows=[{callId:"call_e2e1e57449274d04bcb7f3ae", tool:"read", state:"ok"}]`；
- `sentinelInToolRow=true`、`pathInToolRow=true`；
- 行内文本包含 `SKILL_STUDIO_TOOL_SENTINEL_mxekfb5o_27a07kot`（随机生成，prompt 中不存在）与文件绝对路径；
- 截图显示真实 Read 工具卡片与 Code block 内容。
- 本场景 `approvalSeen=false`（read 在该权限下未触发审批）；审批 DOM 分支已实现，但**不宣称审批卡片已验证**。

### 2.5 P2-06：nonce 实际启用

**第一步调查结论（DSH 0.2.2-rc.5 源码）**：
- `ClientEntries.create()` 只传 `{ name: id }`，boot graph row 只有 `id/url/rev/inject/external` —— **row config 不会到 client half**，所以原来的 `config.nonce` 永远为空。
- 官方支持 Host→page 传递状态的是 `webserver/index-inject` 事件（`IndexInjection` 支持 `{kind:"global"}`），DSH 自己的 `dsh-client-ui-theme` host half 就用它注入 boot 数据。

**实现**：
- `dsh-companion/index.js`（host half）：`apply(ctx, config)` 读取 loader row 的 `nonce`，校验 `^[A-Za-z0-9_-]{16,128}$` 后订阅 `webserver/index-inject`，push `{ kind: "global", name: "dshSkillStudioThemeBridgeNonce", value: nonce }`。
- `client.template.js`（client half）：`expectedNonce = config.nonce || window.dshSkillStudioThemeBridgeNonce`；state 增加 `nonceSource: "config" | "index-inject" | "none"`；nonce 校验、source/origin 校验保持。
- nonce 不进入 URL、日志、诊断值；页面内脚本可读该 global（与 DSH 官方 boot 注入同一边界），跨源父页面读不到子文档，无法伪造消息。
- 文档收窄/校正安全声明：nonce 现在真实生效；若某宿主既不给 config 也不给注入，则 `nonceConfigured:false`，只能声明 source/origin 边界。

**测试**：正确 nonce 通过；错误/缺失被拒绝（revision 不前进）；config 优先于注入值；source 不匹配 / origin 不匹配被忽略；host half 通过官方事件注入且 name 与 client 一致；无/非法 nonce 不注入。

**真实 GUI（`gui/nonce.json`）**：`nonceConfigured=true`、`nonceSource="index-inject"`；通过诊断面 `__dshTheme.apply()`（不带 envelope nonce）发送 → `refused="nonce"`、revision 45→45；随后真实 shell push 恢复 `ok=true, applied=88`。

## 3. 第二轮四条新增意见整改明细

### 3.1 P2-07：`theme-clear` 与 apply 共用 envelope 校验

**问题（评审原文）**：`REQUEST_TYPE` 进入 `applyTheme()/validatePayload()` 做 nonce 校验，而
`CLEAR_TYPE` 直接调用 `clearTheme()`，因此缺失/错误 nonce 的 clear 仍能撤销主题层。

**实现（`dsh-companion/client.template.js`）**：
- 新增纯函数 `validateEnvelope(data, expectedNonce)`：消息对象形状、已知类型、per-instance
  nonce；**managed 模式 `expectedNonce === ""` 时返回 `nonce-unconfigured`（fail-closed）**。
- listener 顺序固定为：真实父窗口 source → 声明的 parent origin → `validateEnvelope` → 按
  type 分派（`CLEAR_TYPE` 才调用 `clearTheme()`）。apply 与 clear 不可能绕过任一检查。
- 删除旧的 `handle()` 兼容分支（它允许裸 payload 直接进入 apply）；payload 校验不再负责
  nonce，nonce 只属于 envelope。
- 新拒绝路径 `refuse(reason)`：只更新 `refused/ok` 并回发 state，**不推进 revision、不替换
  override layer、不删除 presenter 属性**。
- `api.apply`/`api.clear` 保留为同文档诊断入口，并在注释中说明它们不是消息通道（跨源父页面
  无法访问该对象），所有 parent→frame 消息都必须走 listener。

**测试（`test/unit/appearance.cjs` 真实执行 `client.js`，+5 条）**：
- 正确 nonce 的 clear：策略变 `none`、`applied=0`、disposer 被调用、presenter 属性被移除；
- 缺失 nonce 的 clear：`refused="nonce"`，strategy/applied/lastPayload/override 数不变；
- 错误 nonce 的 clear：同上被拒绝；
- 错误 origin 的 clear：`refused="origin"`，主题不变；
- managed 未配置 nonce：apply 与 clear 均 `refused="nonce-unconfigured"`，无 layer。

**真实 GUI（`gui/nonce.json`，`nonce` 步骤 6/6）**：负向/正向探针改为派发真实
`MessageEvent`（`source=window.parent`）而不是调用同文档 `api.apply()`。clear 无 nonce →
`refused="nonce"` 且 applied 88→88、strategy 不变、brand 仍 `#087E72`；clear 正确 nonce +
错误 origin → `refused="origin"`；clear 正确 nonce + origin → `strategy="none"`、`applied=0`；
随后真实 shell push 恢复 `ok=true, applied=88`。

### 3.2 P2-08：nonce 生成改用 CSPRNG

**问题**：`diagnostics.js:createNonce()` 使用 `Math.random()` 逐字符生成 32 位字符串，不是
密码学安全随机源。

**实现（`vscode-extension/diagnostics.js`）**：
- `createNonce()` 改为 32 字节 `globalThis.crypto.getRandomValues`（Web Crypto，Node
  extension host 与 Web Worker host 都可用），hex 编码为 64 字符，满足
  `^[A-Za-z0-9_-]{16,128}$`，也满足 loader `NONCE_PATTERN`。
- 没有可用 CSPRNG 时**抛错 fail-closed**，绝不回退 `Math.random`、固定值或包版本号。
- 保留原调用接口，`chat/view.js`、CSP nonce、companion loader 调用方无需迁移；每个
  Webview 渲染（`resolveWebviewView`）都重新生成一个 per-instance nonce。
- 未引入依赖；`node:crypto` 会被 Web bundle 禁止，故使用平台 Web Crypto。

**测试**：`appearance.cjs` 新增 3 条——格式/长度/64 字符 hex、64 次生成不重复；patch
`getRandomValues` 断言每次 nonce 恰好消费 32 字节且 `Math.random` 零调用；移除
`globalThis.crypto` 时抛错、恢复后可用。`check-manifest.mjs` 增加源码级守卫（禁止
`Math.random(`、要求 `getRandomValues`/`NONCE_BYTES`）。`test/suite/extension.test.js` 改为
断言格式 + 64 字符 + 两次生成不同。

### 3.3 P2-09：收紧真实工具卡片验收

**问题（评审原文）**：`settledRead` 接受 `error`/`stopped`；`realToolResult` 只要求
sentinel 或路径；`sentinelInToolRow` 扫描所有 tool row，不要求与成功的 read 是同一调用。

**实现**：
- 新增 `test/gui/tool-evidence.cjs`：纯函数 `evaluateToolCardEvidence(calls, sentinel)`。
  `pass` 仅当**同一条** `[data-tool=read]` 行 `state === "ok"` 且该行自身 `text` 含 sentinel；
  `labels` 明确忽略（输入元数据不是结果内容）；空 sentinel 直接判失败；`error`/`stopped`/
  其他工具行/路径-only 都不是成功依据。返回 `matchedCallId/readRowCount/okReadRowCount/
  rejectedReadStates` 供证据记录。
- `acceptance.cjs` 的 `themeToolCard`：轮询只等待 ok read 行，按 call id 精确展开一次，
  重新探测后才用纯函数判定；超时保持 `NOT_VERIFIED`。`theme-tool-card.json` 删除
  `sentinelInToolRow`/`pathInToolRow` 这两个可被路径命中的成功字段，改为记录 matched call /
  行计数 / 被拒绝状态 / expandedCallIds。
- 审批卡片仍由 `[data-approval-key]` 独立检测，不参与工具卡片判定；工具卡片路径不使用整页
  `document.body.innerText`。

**负向单测（`test/unit/tool-evidence.cjs`，10/10）**：read error + 路径 → FAIL；read stopped
+ 路径 → FAIL；其他 tool row 有 sentinel → FAIL；write row 有 sentinel → FAIL；read ok 但只有
路径 → FAIL；sentinel 只在 labels → FAIL；空 sentinel → FAIL；同一条 ok read 行含 sentinel →
PASS；sentinel 属于兄弟 read 行 → FAIL；ok read 行含 sentinel 但另有失败 read 行 → PASS。

**真实 GUI（`gui/theme-tool-card.json` + 新截图）**：`toolRows=[read/ok]`、
`matchedCallId=call_84880dd7ca3f4cf4af13f965`、`readRowCount=1`、`okReadRowCount=1`、
`rejectedReadStates=[]`；行内文本含只存在于文件中的 sentinel，prompt 中不存在。

### 3.4 P3-01：文档区分颜色应用与字体/presenter 例外

**问题**：设计文档称 `Theme Application` 不注入 CSS、不写 DOM 样式，但 Typography Lifecycle
明确写 DSH CSS 自定义属性，实现还维护 presenter 属性与 `color-scheme`。

**实现（文档，无行为改动）**：
- `docs/design/02-dsh-theme-productization.md` §2.2 拆成两行：
  「Theme Application（颜色主题）」= 仅官方 `ctx.theme.overrideTokens(source, {light,dark})`，
  不自行注入 CSS 规则、不写颜色 DOM 样式、不接管 DSH color-token 所有权；
  「Theme Application（字体与生命周期，受限例外）」= 只写约定字体自定义属性、首次写入前快照
  原值/priority/存在性、关闭同步与 dispose 恢复、只清理自己拥有的属性、不删除
  ThemePresenter 维护的值、presenter 属性/color-scheme 只在 managed 模式设置。
- 同步 §2.2 Payload 行、§4.2 消息校验描述、§7 结论第 1 条；`vscode-extension/README.md`
  与 `chat/shell.js` 的同类「无 DOM/CSS」表述收窄到颜色路径。
- 未改写架构/优先级，未新增规则。

### 3.5 P3-02：parentOrigin 信任边界（第三轮 P3 收尾）

**问题**：`parentOrigin` 是消息 payload 中由发送方提供的字段。原先 listener 只在它存在且非空时
把它与 `event.origin` 比较，缺失/空值直接跳过；即使比较，也只是自述值与浏览器对同一发送者的
记录一致，一个有意的伪造者可以把两者填成同一个值。P3 要求先调查真实加载链，再决定最小正确方案。

**调查（真实架构，不是形式推断）**：
- shell 是 VS Code Webview 文档（`vscode-webview://<webview-id>`），DSH 是它用 `<iframe>` 嵌入的
  **loopback** 页面（`http://127.0.0.1:<port>/`），两者跨 origin。
- `event.source` / `event.origin` 由浏览器赋值；`event.source === window.parent` 是真实父窗口身份，
  `event.origin` 只是“实际发送者 origin”，不是预期值。
- extension host 无法预先得知 Webview 随机生成的 origin（`webview.cspSource` 只是 CSP source，
  没有 API 返回文档 origin）。
- 浏览器提供了唯一可预先确定、消息无法覆盖的预期值：`location.ancestorOrigins[0]`（页面加载时
  由浏览器根据祖先浏览上下文确定）。
- 受管 DSH Chat 只存在于 VS Code Desktop 的 Chromium/Electron Webview（Web 扩展宿主注册的是
  unavailable 命令），所以该 API 在真实场景可用。

**最终方案（fail-closed，apply 与 clear 完全共用）**：
- `event.source === window.parent` 且 `window.parent !== window`；
- `trustedParentOrigin()` 读取 `location.ancestorOrigins[0]`；API 缺失或值为 opaque `"null"` 时
  拒绝 `origin-unverifiable`，**不**退回“相信声明”或“只比较 event.origin”；
- `event.origin` 必须等于该祖先 origin；
- payload `parentOrigin` 必须存在、非空、且等于该祖先 origin（缺失/空/错误 → `origin`）；
- `validateEnvelope(data, expectedNonce, expectedParentOrigin)` 对 apply 与 clear 共用以上 origin
  门与 nonce；managed 模式无 nonce 整体 fail-closed；
- 所有拒绝统一走 `refuse()`：不推进 revision、不安装/替换/撤销 Token 层、不写 presenter 属性、
  不调用 disposer、不回显被拒绝值，只回一条拒绝诊断；
- origin 锚点是纵深防御，nonce 仍是主认证；没有把 `parentOrigin` 升级为可信来源，也没有为了
  “形式上必填”增加重复校验——用浏览器维护的真实锚点替换了原先的自述比较。

**实现**：
- `dsh-companion/client.template.js`：新增 `trustedParentOrigin()`；`validateEnvelope` 增加
  expected-parent-origin 参数与固定校验顺序；listener 先用浏览器祖先 origin 校验 `event.origin`；
- `dsh-companion/client.js`：由模板 + contract 重新生成；
- `chat/shell.js`：注释明确 `parentOrigin` 是声明而非信任来源；
- `scripts/check-manifest.mjs`：要求 `trustedParentOrigin`/`origin-unverifiable`/`ancestorOrigins`
  标记，并校验 listener 中先解析祖先 origin、再 `validateEnvelope`、最后才 dispatch；
- `test/unit/appearance.cjs`（+8 条）：正常匹配、错误/缺失/空声明、自洽伪造、无 API、
  opaque `"null"`、apply/clear 共用；每条拒绝断言 revision/Token 层/presenter/disposer/payload 不变；
- `test/gui/acceptance.cjs`：`nonce` 步骤扩展为 13 条，真实读取 `location.ancestorOrigins[0]`
  并与 shell origin 对比，派发真实 `MessageEvent` 覆盖 apply/clear 的缺失/空/错误/伪造 origin。

**真实 GUI（`gui/nonce.json` + `rerun-nonce.json`，13/13）**：`location.ancestorOrigins[0]` 为
`vscode-webview://13st3151…`，与 shell `location.origin` 一致、且不等于 DSH frame 自身 origin；
apply 缺失/空/错误 `parentOrigin`、clear 错误/伪造 origin 与无 nonce 均 `refused`；clear 缺失/空
`parentOrigin` 由单测共享 gate 覆盖（GUI 未单独构造这两个 clear 变体）；拒绝期间 revision=28、
applied=88、strategy、brand、presenter 属性全部不变；正确 nonce + 浏览器祖先 origin 的 clear 才
`strategy="none"`、`applied=0`；随后真实 shell push 恢复 `ok=true, applied=88`。

## 4. 本轮修改文件

| 文件 | 变更 |
|---|---|
| `vscode-extension/dsh-companion/contract.cjs` | HC 专用语义 fallback、`hcFallback`、HC-managed extraTokens 抑制、HC 诊断、头注释优先级 |
| `vscode-extension/dsh-companion/client.template.js` | 字体所有权快照/恢复（P2-01/02）、index-inject nonce 读取与 `nonceSource` |
| `vscode-extension/dsh-companion/client.js` | 重新生成（单一契约 + 模板） |
| `vscode-extension/dsh-companion/index.js` | host half 通过 `webserver/index-inject` 注入 per-instance nonce |
| `vscode-extension/theme/sync.js` | `resolveTokenOverrides` 诊断、HC scheme、contrast probes、HC 诊断色 |
| `vscode-extension/theme/dsh-theme-contract.cjs` | 重新生成副本 |
| `vscode-extension/chat/shell.js` | HC fallback/extra 抑制镜像、live `followFontSize`、HC 诊断上报 |
| `vscode-extension/chat/view.js` | push `followFontSize`、nonce/fallback 诊断字段 |
| `vscode-extension/scripts/check-manifest.mjs` | 校验字体所有权与 nonce 通道标记，禁止回退 `clearFonts` |
| `vscode-extension/test/unit/appearance.cjs` | 新增 23 条：字体生命周期、HC fallback、extraTokens 优先级、nonce/source/origin、shell live toggle |
| `vscode-extension/test/gui/acceptance.cjs` | 重写工具卡片验收（真实 DOM）、新增 `fontToggle` / `nonce` 步骤、诊断 nonce 字段、focus 无关的 workbench 主题断言；第二轮：工具卡片改为纯函数判定、nonce 负向/正向改为真实 `MessageEvent` 并覆盖 clear |
| `vscode-extension/test/gui/tool-evidence.cjs`（新增） | 工具卡片成功的纯判定规则（同一条 `read/ok` 行 + 结果 sentinel） |
| `vscode-extension/test/unit/tool-evidence.cjs`（新增） | 10 条工具卡片 false-positive 负向/正向用例 |
| `vscode-extension/diagnostics.js` | P2-08：`createNonce()` 改用 `globalThis.crypto.getRandomValues`（32 字节 hex），无 CSPRNG 时 fail-closed |
| `vscode-extension/dsh-companion/client.template.js` | P2-07：`validateEnvelope` 统一 apply/clear 的 source/origin/nonce 校验，managed 无 nonce fail-closed |
| `vscode-extension/dsh-companion/index.js` | host half 通过 `webserver/index-inject` 注入 per-instance nonce（注释同步 64 字符 nonce 形状） |
| `vscode-extension/scripts/check-manifest.mjs` | 校验字体所有权、apply/clear 共用 envelope、禁止 `Math.random(`、要求 CSPRNG |
| `vscode-extension/test/suite/extension.test.js` | CSPRNG nonce 的格式/长度/唯一性断言 |
| `docs/design/02-dsh-theme-productization.md` | 字体生命周期、HC fallback、extraTokens/HC 优先级、nonce 真实通道；第二轮：颜色应用与字体/presenter 受限例外分离 |
| `vscode-extension/README.md` | 第二轮：颜色应用范围与字体/presenter 例外表述同步 |
| `docs/design/03-theme-token-mapping.md` | 统一优先级、修正「由契约生成」的不准确表述 |
| `vscode-extension/dsh-companion/client.template.js` | 第三轮 P3-02：`trustedParentOrigin()`（浏览器 `location.ancestorOrigins[0]` 锚点）、`validateEnvelope` 增加 expected-parent-origin、listener 先校验 event origin 再 envelope |
| `vscode-extension/dsh-companion/client.js` | 第三轮：重新生成 |
| `vscode-extension/chat/shell.js` | 第三轮：注释明确 `parentOrigin` 是声明而非信任来源（apply/clear 两处） |
| `vscode-extension/scripts/check-manifest.mjs` | 第三轮：要求 `trustedParentOrigin`/`origin-unverifiable`/`ancestorOrigins`，并校验 listener 校验顺序 |
| `vscode-extension/test/unit/appearance.cjs` | 第三轮 +8 条：正常匹配、错误/缺失/空声明、自洽伪造、无 API、opaque `"null"`、apply/clear 共用；拒绝不变量（revision/Token 层/presenter/disposer/payload） |
| `vscode-extension/test/gui/acceptance.cjs` | 第三轮：`nonce` 步骤扩展为 13 条，真实读取 `ancestorOrigins` 并对比 shell origin，覆盖 apply/clear 缺失/空/错误/伪造 origin；launch 清理强制终止遗留的 Electron 单实例锁 |
| `docs/design/02-dsh-theme-productization.md` | 第三轮：新增 §4.3 parent origin 信任边界（三类 origin + 声明字段 + nonce 的信任表与最终方案） |
| `docs/evidence/theme/*` | 本轮 GUI 证据、本报告、README |

未改：DSH 上游源码、用户全局 DSH Profile/插件、payload 1.0 字段、实例隔离/`--patch` 加载、PR #18 的布局工作。envelope 安全边界按 P3-02 收紧（见 §3.5），不属于放宽或重写已复核实现。

## 5. 自动化测试结果

在 `vscode-extension/` 下（本轮提交前执行）：

```
node test/unit/all.cjs
  13/13 transport tests passed
  101/101 appearance tests passed       # 本轮 +8（P3-02）
  10/10 tool-evidence tests passed
  3/3 suites passed                     # 124/124

npm run build          # node / web bundles
npm run check          # 生成物 parity + manifest checks passed
npm run test:web       # 10 passing
npm run test:desktop   # 8 passing（CI 下载 VS Code 1.149.1 Electron extension host；本地 GUI 为 1.149.0）
npm run package:vsix   # 32 files；本地验收构建 114.74 KB，CI 同提交 114.6 KB（同为 32 files）
```

断言只增不减：appearance 从 62 → 85 → 93 → 101 条；新增工具卡片判定套件 10 条；新增测试全部是行为
断言（在 VM 中执行真实 `client.js`、patch 平台 CSPRNG、执行纯判定函数），不是放宽旧断言。
P3-02 的 8 条测试读取真实 `client.js` 在 VM 中的 listener，并逐条断言拒绝不变量。

本轮 CI（最终 Head 的 GitHub Actions `verify`）以 PR #21 正文链接为准；本报告随最终 Head 提交，
不在仓库内固化一个会随后续提交失效的 run id。

## 6. 真实 GUI 验收

环境与复现见 `docs/evidence/theme/README.md`。本轮在全新隔离 profile + 本轮 VSIX 复跑 **54/54**
断言 PASS（16 个步骤）；未重跑的 4 个步骤保留 8/8 证据（合计 62/62）：

| 步骤 | 结果 | 关键实测 |
|---|---|---|
| preflight | 5/5 | 一个 0.4.0 VSIX（本轮 SHA-256 `C0E1C2D0…3626D`）；两主题+图标+companion；用户 DSH Desktop 未受影响 |
| themeLight | 1/1 | workbench `rgb(255,255,255)` |
| chatOpen | 3/3 | 右侧栏 loopback DSH frame、composer/transcript、workspace 绑定实例 |
| bridge | 6/6 | `official-override-tokens`、`applied=88`、`nonceConfigured=true`、`nonceSource=index-inject`、无凭据泄露 |
| panelGeometry | 4/4 | 300/400/600px 宽度损失 2px、无 header/状态条、iframe 填满视口 |
| themeDark | 2/2 | Dark 品牌 `#2FB39C`、画布 `#15171b`、同一文档 |
| fontSize | 2/2 | code 16px（clamp）、text 13px、不重载 |
| fontToggle | 5/5 | 关闭 → 14px/11px；再开 → 13px/16px；terminal 恒 13px；幂等 |
| highContrast | 1/1 | 纯黑/白字/对比边框 |
| themeHighContrast | 1/1 | 品牌不强制（`#000000`）、focus `#f38518` |
| themeSwitch | 1/1 | 同一文档 Light→Dark，品牌 `#087E72`→`#2FB39C` |
| themeToolCard | 1/1 | `matchedCallId` 为同一条 `read/ok` 行；`rejectedReadStates=[]`；文件内 sentinel |
| narrow | 3/3 | 300/400/600px 重排、无横向溢出、composer 可用 |
| layout | 3/3 | Explorer + editor + DSH Chat 并存、palette 可重开、无扩展 title action |
| diagnostics | 3/3 | `applied=88`、`nonceConfigured=true`、无 unknown theme-state |
| nonce（browser-anchored origin + apply/clear envelope） | 13/13 | 真实 `location.ancestorOrigins[0]`=`vscode-webview://13st3151…` 且等于 shell origin、不同于 DSH frame origin；apply/clear 缺失/空/错误/自洽伪造 origin 全部 `refused="origin"`，无 nonce 全部 `refused="nonce"`；拒绝期间 revision/applied/strategy/brand/presenter 不变；正确组合撤层；真实 shell push 恢复 |
| themeComposer / themeConversation / themeMenu / themeOtherLight | 8/8 | 上一轮证据保留（本轮未重跑，文件保留） |

## 7. Theme Diagnostics（节选）

```json
{
  "themeSync": {
    "enabled": true,
    "active": true,
    "channel": "official-override-tokens",
    "applied": 88,
    "revision": 45,
    "dropped": 0,
    "refused": null,
    "ok": true,
    "bridgeDeployed": true,
    "nonceConfigured": true,
    "nonceSource": "index-inject",
    "highContrastFallback": { "highContrast": false, "hcFallbackTokens": [], "suppressedExtraTokens": [] },
    "compatibility": { "ok": true, "reason": "supported", "dshVersion": "0.2.2-rc.5" }
  }
}
```

High Contrast 运行期间 bridge 事件记录 `highContrast:true` 且 `hcFallbackTokens` 含 6 个 Token —— 这些是该内置 HC 主题缺失 probe id 的语义降级项，诊断如实报告为 fallback，不声称对比度已验证。

## 8. 未解决 / 阻塞

| 问题 | 状态 | 说明 |
|---|---|---|
| 独立复核（外部评审者） | **待外部完成** | 实现者不自行宣布复核通过；本轮由独立上下文复核者对新 Head 做代码复核与独立整合复核，结论记录在 PR #21 Conversation。不提交 GitHub APPROVE；PR #21 保持 OPEN / Draft，交由外部评审者对新 Head 复核。 |
| 审批卡片真实触发 | 未触发 | 本场景 read 未要求审批；审批 DOM 分支已实现但本报告不宣称其已验证（审批卡片证据 N/A）。 |
| DSH `hero.headline` 文案 | 上游限制 | Theme API 不覆盖文案，需上游或独立 locale 插件。 |
| 独立安装/独立版本/发布 | 本轮范围外 | 仍随扩展 0.4.0 通过 `--patch` 部署；不做产品化拆分。 |
| **PR #18 extension-host reload 恢复** | **基础分支独立阻塞** | 属于 stacked base `feat/vscode-ui-round` 的独立问题；本轮不修改 PR #18、不绕过、不宣称已解决。该阻塞未解决前，整个 stacked PR 链（含 PR #21）不具备合入条件。 |
| GitHub Actions `verify` | 推送后确认 | 本地等价命令（unit/check/test:web/test:desktop/build/VSIX）全部通过；最终远端证据以最终 Head 的 `verify` workflow 为准，链接记录在 PR #21 正文。 |

## 9. 自审要点

- 没有「只修测试」：每条意见都有实现改动 + 行为测试 +（适用时）真实 GUI 证据。
- 没有降低断言：appearance 62 → 85 → 93 → 101 条，新增 tool-evidence 10 条；GUI 本轮 54/54 + 保留 8/8。
- 单一真源未变：`contract.cjs` 仍是唯一 Theme Contract；`theme/dsh-theme-contract.cjs` 与 `client.js` 由 `build-theme.mjs --check` 校验；shell 与 contract 输出有 parity 测试。
- payload 1.0、字段/颜色/allow-list 校验未放宽；消息 envelope 的 origin 门按 P3-02 收紧为“浏览器祖先 origin + 声明必须匹配 + nonce”，apply/clear 共用且 managed 无 nonce fail-closed。
- P3-02 没有把 `parentOrigin` 当成可信来源，也没有引入与真实架构不符的“预置 origin 常量”；平台提供的 `location.ancestorOrigins[0]` 是唯一可信锚点，缺失时 fail-closed。
- 工具卡片判定改为纯函数单点真源，路径/label/其他工具行/error/stopped 均不可能 PASS。
- 未修改 PR #18 的布局工作、未改 Base、未合并、未发 Tag/包；未 Resolve 旧 Review Thread、未提交 APPROVE。
