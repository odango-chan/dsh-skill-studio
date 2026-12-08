# 0.4.0 主题体系整改报告（DSH Chat）· 含六条 P2 评审整改

- 基线：`feat/vscode-ui-round` @ `ce41386`（PR #18 / 0.4.0 UI 收敛）
- 分支：`feat/theme-remediation`；Draft PR #21（base `feat/vscode-ui-round`，保持 OPEN / Draft）
- 评审基线：PR #21 Head `9f47fc09291a1ee13aa07af74c32415ff5f815fb`；整改后的最新 Head 见 PR 页面
- 日期：2026-12-08
- 关联：Issue #19（DSH Theme 独立化方向，仅记录边界，本轮不做产品化拆分）

## 1. 结论先行

六条 P2 行内评审意见**全部按实现修复**，没有用「只改测试」或「只改文档」的方式绕过：

| 项目 | 结果 | 关键证据 |
|---|---|---|
| P2-01 字体开关关闭后恢复原值 | **PASS** | 单测 5 条 + GUI `fontToggle` 5/5（关闭后回到 DSH presenter 的 14px/11px） |
| P2-02 cleanup 字体所有权 | **PASS** | 单测 6 条（standalone/managed dispose、双 dispose、terminal 不变）+ GUI 同一生命周期 |
| P2-03 High Contrast 专用 fallback | **PASS** | 单测 4 条 + GUI High Contrast（品牌 `#000000`、焦点 `#f38518`、fallback 诊断 6 项） |
| P2-04 extraTokens 不得覆盖 HC | **PASS** | 单测 3 条 + shell/contract 双向 parity + 设计文档统一优先级 |
| P2-05 工具卡片 GUI 假阳性 | **PASS** | 真实 `[data-chat-call-id]`/`[data-tool=read][data-state=ok]` + 仅存在于文件中的 sentinel + 截图 |
| P2-06 nonce 实际未启用 | **PASS** | 官方 `webserver/index-inject` 通道；GUI `nonceConfigured=true`/`nonceSource=index-inject`；无 nonce 消息被拒绝 |

- 自动化：**98/98**（appearance 85 + transport 13）；`test:web` 10 passing；`test:desktop` 8 passing；build/check PASS。
- 真实 GUI：**52/52** 断言 PASS（VS Code 1.149.0 + DSH 0.2.2-rc.5，VSIX `32 files / 112.63 KB`，SHA-256 `4B89A41F5BB8CFB0D2FA2B2928571B700AE4B6125B3F167C61B70C569F03A8EC`）。
- **独立复核状态**：两轮独立评审必须由非 DeepSeek 评审者完成；当前执行环境只提供 DeepSeek 路由，因此本报告不宣称独立评审已通过（见 §7），也不提交 GitHub APPROVE。

## 2. 六条 P2 整改明细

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

## 3. 本轮修改文件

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
| `vscode-extension/test/gui/acceptance.cjs` | 重写工具卡片验收（真实 DOM）、新增 `fontToggle` / `nonce` 步骤、诊断 nonce 字段、focus 无关的 workbench 主题断言 |
| `docs/design/02-dsh-theme-productization.md` | 字体生命周期、HC fallback、extraTokens/HC 优先级、nonce 真实通道 |
| `docs/design/03-theme-token-mapping.md` | 统一优先级、修正「由契约生成」的不准确表述 |
| `docs/evidence/theme/*` | 新 GUI 证据、本报告、README |

未改：DSH 上游源码、用户全局 DSH Profile/插件、payload 1.0 字段与安全边界、实例隔离/`--patch` 加载、PR #18 的布局工作。

## 4. 自动化测试结果

在 `vscode-extension/` 下：

```
node test/unit/all.cjs
  13/13 transport tests passed
  85/85 appearance tests passed
  2/2 suites passed

npm run build          # node / web bundles
npm run check          # 生成物 parity + manifest checks passed
npm run test:web       # 10 passing
npm run test:desktop   # 8 passing（Electron extension host, VS Code 1.149.0）
```

断言只增不减：appearance 从 62 条增加到 85 条；新增测试全部是行为断言（在 VM 中执行真实 `client.js`，或比较 shell 与 contract 输出），不是放宽旧断言。

## 5. 真实 GUI 验收

环境与复现见 `docs/evidence/theme/README.md`。**52/52 断言 PASS**：

| 步骤 | 结果 | 关键实测 |
|---|---|---|
| preflight | 5/5 | 一个 0.4.0 VSIX；两主题+图标+companion；用户 DSH Desktop 未受影响 |
| themeLight | 1/1 | workbench `rgb(255,255,255)` |
| chatOpen | 3/3 | 右侧栏 477px、真实 DSH client、实例绑定 workspace |
| bridge | 6/6 | `official-override-tokens`、`applied=88`、`nonceConfigured=true`、`nonceSource=index-inject` |
| panelGeometry | 4/4 | 300/400/600px 无溢出、无 header/padding |
| themeDark | 2/2 | `#15171b`、`#e6ebf2`、同一 `timeOrigin` |
| fontSize | 2/2 | code 16px（clamp）、text 13px、不重载 |
| fontToggle | 5/5 | 关闭 → 14px/11px；再开 → 13px/16px；terminal 恒 13px；幂等 |
| highContrast | 1/1 | 纯黑/白字/对比边框 |
| themeComposer | 5/5 | 品牌 `#087E72`、hover `#056D64`、focus `#31A795`、代码块 `#f3f6f5` |
| themeConversation | 1/1 | 真实 agent 回复 `BRAND_7` |
| themeMenu | 1/1 | 菜单 `#ffffff` |
| themeOtherLight | 1/1 | 品牌不变、base 跟随其他主题 |
| themeSwitch | 1/1 | 同一文档 Light→Dark |
| themeHighContrast | 1/1 | 品牌不强制 |
| themeToolCard | 1/1 | 真实 `read/ok` 工具卡片 + 文件内 sentinel |
| narrow | 3/3 | 300/400/600 重排、无横向溢出 |
| layout | 3/3 | Explorer + editor + DSH Chat 三栏，无重复 view action |
| diagnostics | 3/3 | `applied=88`、`nonceConfigured=true`、无 unknown theme-state |
| nonce | 3/3 | 无 nonce 被拒绝；正确 nonce 的 shell push 通过 |

## 6. Theme Diagnostics（节选）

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

## 7. 未解决 / 阻塞

| 问题 | 状态 | 说明 |
|---|---|---|
| 两轮独立评审（非 DeepSeek） | **BLOCKED（外部能力）** | 本执行环境仅提供 DeepSeek 模型路由；按任务要求不得使用 DeepSeek 作独立评审者，因此未伪造独立评审结论，也不提交 GitHub APPROVE。需要在有非 DeepSeek 评审者的环境完成第一轮代码评审与第二轮整合复核。 |
| 审批卡片真实触发 | 未触发 | 本场景 read 未要求审批；审批 DOM 分支已实现但本报告不宣称其已验证。 |
| DSH `hero.headline` 文案 | 上游限制 | Theme API 不覆盖文案，需上游或独立 locale 插件。 |
| 独立安装/独立版本/发布 | 本轮范围外 | 仍随扩展 0.4.0 通过 `--patch` 部署；不做产品化拆分。 |
| GitHub Actions `verify` | 待推送后确认 | 本地等价命令全部通过；最终远端证据以 PR #21 的 `verify` workflow 为准。 |

## 8. 自审要点

- 没有「只修测试」：每条 P2 都有实现改动 + 行为测试 + 真实 GUI 证据。
- 没有降低断言：appearance 62 → 85 条，GUI 29 → 52 条。
- 单一真源未变：`contract.cjs` 仍是唯一 Theme Contract；`theme/dsh-theme-contract.cjs` 与 `client.js` 由 `build-theme.mjs --check` 校验；shell 与 contract 输出有 parity 测试。
- payload 1.0、字段/颜色/allow-list 校验、source/origin 边界未放宽；nonce 从「未启用」变为真实启用（诊断可证）。
- 未修改 PR #18 的布局工作、未改 Base、未合并、未发 Tag/包。
