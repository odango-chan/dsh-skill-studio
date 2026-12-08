# 0.4.0 主题体系整改报告（DSH Chat）

- 基线：`feat/vscode-ui-round` @ `ce41386`（PR #18 / 0.4.0 UI 收敛）
- 分支：`feat/theme-remediation` @ `8a3f2c1`；独立 Draft PR #21（base `feat/vscode-ui-round`）
- 日期：2026-12-08
- 关联：Issue #19（DSH Theme 独立化方向，仅记录边界，本轮不做产品化拆分）

## 1. 结论先行

**0.4.0 主题视觉整改达到本轮完成标准：**

- DSH 的基础外观跟随 VS Code（画布/面板/正文/边框/字体/代码块背景）。
- 品牌色（主色、主按钮、Hover、Focus、链接、选中、用户气泡、品牌强调）由 SKILL Studio
  统一管理，**不再随 VS Code 的 `button.background` / `focusBorder` 变化**。
- 浅色主题的蓝灰残留（次要按钮、工具栏、代码块、Preview 标签、菜单/hover、行内代码）
  已修正；深色与浅色品牌语言一致（`#087E72` 系 / `#2FB39C` 系）。
- High Contrast 优先可读性，品牌不强制。
- 真实 GUI 核心断言 **29/29 PASS**；单元测试 **61/61 + 2/2 suites**。

剩余问题（不阻塞 0.4.0）：工具卡片/审批卡片的独立 GUI 截图（见 §7）、DSH 上游文案、
独立插件发布（本轮明确不做）。

## 2. 修改文件

| 文件 | 变更 |
|---|---|
| `vscode-extension/dsh-companion/contract.cjs` | **新增**：DSH Theme 唯一真源（Brand Palette、88 条 Token 规则、155 个已验证 Token allow-list、standalone 默认层、颜色/extraTokens 校验） |
| `vscode-extension/dsh-companion/client.template.js` | **新增**：companion client 模板（与 0.4.0 相同的安全边界/消息校验/生命周期） |
| `vscode-extension/dsh-companion/client.js` | **重新生成**：内联 contract；standalone 默认品牌层；托管态按 payload scheme 折叠 pair |
| `vscode-extension/dsh-companion/package.json` | 描述更新；`files` 增加 `contract.cjs`（版本仍为 0.4.0，不独立版本化） |
| `vscode-extension/scripts/build-theme.mjs` | **新增**：从真源生成 client bundle 与 VS Code 侧契约副本；`--check` 防止漂移 |
| `vscode-extension/theme/dsh-theme-contract.cjs` | **新增（生成）**：VS Code 扩展/Shell 消费的契约副本 |
| `vscode-extension/theme/sync.js` | 删除内嵌 TOKEN_MAP/FALLBACK 定义，改为消费契约；`buildTokenOverrides` 委托给 contract；修正 payload `accent` 为品牌值 |
| `vscode-extension/chat/shell.js` | payload 构建改为规则驱动（brand/neutral/context）；品牌 palette 由 host 注入；颜色白名单校验；删除启发式 fallback |
| `vscode-extension/chat/view.js` | `themeConfig` 注入 `brand`/`fallbacks`/`contractVersion`；诊断增加 `themeContractVersion` |
| `vscode-extension/scripts/check-manifest.mjs` | 校验 contract 真源/生成副本字节一致、规则数/allow-list 下限、client 含 standalone 路径 |
| `vscode-extension/package.json` | 新增 `build:theme` / `check:theme`；`check` 前置生成物 parity 检查 |
| `vscode-extension/.vscodeignore` | 排除 source-only `client.template.js` |
| `vscode-extension/themes/skill-studio-light-color-theme.json` | 去蓝灰：代码块/工具栏/次要按钮/列表 hover/菜单边框/链接 active 等 |
| `vscode-extension/themes/skill-studio-dark-color-theme.json` | 去蓝灰：代码块/卡片/菜单/边框/链接；新增 `toolbar.*` |
| `vscode-extension/test/unit/appearance.cjs` | 品牌稳定性、语义色独立、HC 让位、extraTokens 优先级/拒绝规则、DSH Token 存在性、生成物 parity、shell↔contract 等价、standalone/managed 运行时行为 |
| `vscode-extension/test/gui/acceptance.cjs` | 新增 7 个主题验收步骤 + `themeSignals`/`brandIsIntact` 断言 |
| `docs/design/02-dsh-theme-productization.md` | **新增**：架构边界、统一契约、设计规范、两种场景、安装/加载区别、演进路线、产品化问题回答 |
| `docs/design/03-theme-token-mapping.md` | **新增（由契约生成）**：完整 Token 映射表 + 优先级 + 上游空缺 |
| `docs/evidence/theme/dsh-0.2.2-rc.5-tokens.json` | **新增**：从 DSH 0.2.2-rc.5 `design-platform.css` 提取的 155 个真实 Token |
| `docs/evidence/theme/README.md` | **新增**：GUI 验收证据索引与结果 |
| `docs/evidence/theme/gui/*` | **新增**：8 类场景截图 + 诊断/状态 JSON |
| `docs/evidence/theme/remediation-report.md` | 本报告 |

未改：DSH 上游源码、用户全局 DSH Profile/插件、`setTheme`/`setFontSize`/`setFontFamily` 等持久化 API、
payload 1.0 的安全边界与消息校验、实例隔离/`--patch` 加载方式。

## 3. 颜色变化（关键项）

| DSH Token / 场景 | 整改前 | 整改后（Light / Dark） | 说明 |
|---|---|---|---|
| `brand-primary` / 主按钮 | 跟随 VS Code `button.background`（其他主题会变蓝） | `#087E72` / `#2FB39C` | 品牌由 SKILL Studio 管理 |
| 发送按钮（`button-info-fill`） | DSH 默认 `#3964FE` / `#679EFE`（蓝） | `#087E72` / `#2FB39C` | DSH 把发送键放在 info fill，产品语义是主操作 |
| `button-primary-hover` | `#056D64`（SKILL 主题）/ 其他主题按钮 hover | `#056D64` / `#28A08B` | 固定品牌 |
| `border-selected` / Focus | 跟随 `focusBorder`（其他主题为蓝） | `#31A795` / `#2FB39C` | Focus 品牌化 |
| `link` | 跟随 `textLink.foreground`（其他主题蓝/青） | `#087E72` / `#3FC9B0` | 品牌链接 |
| `state-business-primary`（产品强调/Focus ring） | `editorInfo.foreground` / `focusBorder` | 品牌 | DSH 的 "business" = 产品强调色 |
| `button-tool-bar-fill` | `button.secondaryBackground`（SKILL Light `#EDF3F9`） | `#F0F6F4` / `#1D2326` | 次要按钮/工具栏去蓝灰 |
| `button-tool-bar-hover` | 回退到 `list.hoverBackground` `#EEF5F8`；主题未定义 `toolbar.hoverBackground` | `#E3F1EC` / `#232D2A`；主题补 `toolbar.hoverBackground` | Hover 统一 |
| `markdown-code-block` | `textCodeBlock.background` `#EDF3F9`（冷蓝） | `#F3F6F5` / `#1E2126` | 中性干净 |
| `markdown-code-block-banner` | `editorGroupHeader.tabsBackground` `#F5F7FB` | `#EBF0EE` / `#171A1E` | 中性 |
| `markdown-inline-code` | **错误映射**到 `textPreformat.foreground`（把背景染成前景绿） | `#EFF4F2` / `#20262A` | 语义修正为背景 |
| `markdown-placeholder` | **错误映射**到 `editor.foreground` | `#E6EDEA` / `#1A1F22` | 语义修正 |
| `label-primary-bluish`（Preview 标签） | DSH 默认 `#0E3074`（深蓝） | `#0B7165` / `#7FD9C4` | 品牌 ink |
| `specific-bubble`（用户气泡） | Light `list.inactiveSelectionBackground`；Dark `#20262C`（冷灰） | `#F0F6F4` / `#1F3A35` | 气泡与背景可区分且品牌一致 |
| `interactive-bg-hover-solid` | DSH bluish `#F1F3F5` / `#353638` | `#F0F6F4` / `#1D2326` | Hover 统一 |
| 滚动条 | `scrollbar-thumb-l1`（**不存在的 Token，静默失效**） | 真实 `scrollbar-bg-l1/l2`、`scrollbar-hover-l1/l2` | 修复错误映射 |
| 品牌在 Deep/Dark 切换 | pair 两槽同值（0.4.0），深色仍是浅品牌 | 托管 apply 前按 payload scheme 折叠 pair | 真实 GUI 验收发现的回归 |

批量变化：Token 规则 **45 → 88**；allow-list **45（手写）→ 155（DSH 定义校验）**。

## 4. 自动化测试结果

在 `vscode-extension/` 下：

```
node test/unit/all.cjs
  61/61 appearance tests passed
  2/2 suites passed

node scripts/build-theme.mjs --check      # 生成物与单一真源一致
node scripts/build.mjs                    # node 204.6kb / web 26.5kb
node scripts/check-manifest.mjs           # Manifest checks passed: 0.4.0 ...
```

覆盖：SKILL Studio Light/Dark、其他 VS Code 浅色/深色、HC Light/Dark（规则层）、
实时切换、关闭后清理、再次开启、`extraTokens` 优先级、未知 Token/非法颜色拒绝、
standalone 默认层、managed pair 折叠、shell 与 contract 解析等价、生成物 parity、
DSH 0.2.2-rc.5 Token 存在性（含 `scrollbar-*` 回归断言）。

扩展宿主用例同样在本机执行并通过：

```
npm run test:web      # 10 passing
npm run test:desktop  # 8 passing（Electron extension host, VS Code 1.149.0）
```

`test:web` 覆盖 view 生命周期、Web extension 激活、DSH Chat fail-closed 行为；
`test:desktop` 覆盖 Node 入口加载、视图渲染/重试、诊断 Output Channel、DSH Chat 视图
贡献、受管实例启动/重连、shell 仅 frame loopback adapter。

## 5. 真实 GUI 验收

环境与复现见 `docs/evidence/theme/README.md`。核心断言 **29/29 PASS**：

| 步骤 | 关键实测 | 结果 |
|---|---|---|
| preflight | 1 个 VSIX/0.4.0/两主题+图标+companion；用户 DSH Desktop 未受影响 | 5/5 |
| themeLight | 真实 workbench 白色标题栏 | 1/1 |
| chatOpen | 右侧栏 477px、真实 DSH client、实例绑定 workspace | 3/3 |
| bridge | `official-override-tokens`、`applied=88`、`dropped=0`、`contractVersion=2.0`、`mode=managed` | 6/6 |
| themeComposer | 品牌 `#087E72`/hover `#056D64`/focus `#31A795`；发送键 `rgb(8,126,114)`；工具栏 `#F0F6F4`；代码块 `#f3f6f5`；Preview ink `#0B7165` | 5/5 |
| themeConversation | 真实 agent 回复 `BRAND_7`，品牌保持 | 1/1 |
| themeMenu | 菜单 `#ffffff`、hover `#F0F6F4` | 1/1 |
| themeOtherLight | 其他浅色主题：base 文字变 `#3b3b3b`、品牌仍 `#087E72` | 1/1 |
| themeSwitch | 同一文档 Light→Dark：`#087E72→#2FB39C`、`#ffffff→#15171b`、`timeOrigin` 不变 | 1/1 |
| themeHighContrast | 纯黑/白字/对比边框，品牌不强制 | 1/1 |
| diagnostics | `rev=42`、`dropped=0`、`refused=null`、`ok=true`、无 unknown theme-state | 2/2 |

关键截图：`theme-01`…`theme-08`（见 README 表格）。

## 6. Theme Diagnostics（节选）

```json
{
  "themeSync": {
    "enabled": true,
    "active": true,
    "channel": "official-override-tokens",
    "applied": 88,
    "revision": 42,
    "dropped": 0,
    "refused": null,
    "ok": true,
    "bridgeDeployed": true,
    "compatibility": { "ok": true, "reason": "supported", "dshVersion": "0.2.2-rc.5" }
  }
}
```

`applied=88` 仅证明覆盖层工作正常；视觉正确性由 §5 的实测 Token 值与截图证明。

## 7. 剩余问题与是否影响 0.4.0

| 问题 | 影响 | 结论 |
|---|---|---|
| 工具卡片/审批卡片独立截图未取得（agent 工具轮 50s+ 仍在 Deep diving，无审批弹出） | 证据完整度 | **不阻塞**：Token 层已由 `themeComposer`/`bridge` 覆盖；建议下轮用确定性 tool 场景补图 |
| DSH `hero.headline` 文案 "Into the Unknown" 不可由 Theme API 改 | 产品文案 | **不阻塞**：上游 locale；改需上游修改或独立 locale 插件（Issue #19 后续） |
| 独立安装/独立版本/发布未做 | 产品化 | **不阻塞**：本轮范围明确不含产品化；`--patch` 受管加载保持 |
| 上游未定义 `separator-primary`/`fill-l1/l2` | 个别容器背景 | **不阻塞**：上游空缺，不发明 Token |
| toast/hovercard/JSON-tree/diff/chart 保持 DSH 默认 | 语义色 | 有意保留，避免过度品牌化 |
| 本机 CI 矩阵 | 通过 | unit 61/61、`test:web` 10 passing、`test:desktop` 8 passing、build/check PASS；PR #21 的 Actions `verify` 为最终远端证据 |

**结论：不影响 0.4.0 发布。** 本轮完成的是视觉与映射整改、单一契约边界、真实 GUI 核心验收。

## 8. 自审要点

- 每个 allow-list Token 都来自 DSH `0.2.2-rc.5` 定义（`docs/evidence/theme/dsh-0.2.2-rc.5-tokens.json`），
  无自造 Token；`--dsw-static-*` 不在覆盖范围。
- 品牌值不取 VS Code 按钮/焦点色；基础层/文字/边框/语义色仍跟随宿主。
- 双向 parity：`theme/dsh-theme-contract.cjs` 必须与 `dsh-companion/contract.cjs` 字节一致（CI check）。
- 行为一致性：shell 内联解析与 contract 解析在同一输入下输出一致（单测）。
- 安全边界未放宽：payload 字段/schema/revision/nonce/origin/allow-list/颜色字面量校验保留；
  未知 Token 仍被丢弃并计数。
- 生命周期未变：一层一 source、重复 apply 替换、clear/dispose 恢复 DSH 原生主题；
  不使用会写 Profile 的 API。
- 字体同步未回归：`13px/14px`、真实字体族在 GUI 中复测通过。
- 深色品牌回归已修复并有单测 + GUI 证据（`themeSwitch`、`state-dark.json`）。
