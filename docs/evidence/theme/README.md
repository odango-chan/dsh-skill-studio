# 0.4.0 主题整改 · 真实 GUI 验收证据

本目录是 2026-12-08 在 **真实 VS Code Desktop + 受管 DSH** 环境完成的主题整改验收证据。
不是单元测试的截图，也不是静态页面：所有断言读取运行中的 DSH 文档、Webview shell、
扩展输出通道和隔离 Profile 里的实例记录。

## 1. 环境与构建

| 项 | 值 |
|---|---|
| 时间 | 2026-12-08（Asia/Shanghai） |
| 代码 | 分支 `feat/theme-remediation`，提交 `8a3f2c1`，Draft PR #21（base `feat/vscode-ui-round`） |
| OS | Windows 11 x64 |
| VS Code Desktop | `1.149.0`（`fd90a6deb021003d28f232fd2199a70348aa3d28`，Electron 43.8.13） |
| DSH | `0.2.2-rc.5`（`9c2670d3bce5275e0d1610272958121af87787bb`） |
| 扩展 | `odango-chan.skill-studio 0.4.0`，由 VSIX 安装到隔离 `--user-data-dir` / `--extensions-dir` |
| VSIX | 32 files / 103.7 KB；SHA-256 `0DD879B25D17C257CF493DCCA2C465FDB67C03ADC7845566BDCA8D2DF84C63B6` |
| 用户自己的 DSH Desktop | 验收期间保持运行、未被触碰 |

> Windows 路径长度说明：本分支位于深层 worktree，受管实例的 DSH profile staging
> （`mkdtemp`）会触发 `ENAMETOOLONG`。因此验收在短路径副本 `C:\dsh-ui` 中执行
> （驱动 `acceptance.cjs` 支持 `ACCEPT_REPO` 覆盖），但**被测扩展/VSIX、驱动代码与
> 仓库内容完全一致**。这是环境路径限制，不是产品缺陷；仓库路径较短的机器不受影响。

## 2. 驱动

- `vscode-extension/test/gui/acceptance.cjs`（本轮新增 `themeComposer`、`themeConversation`、
  `themeMenu`、`themeOtherLight`、`themeSwitch`、`themeHighContrast`、`themeToolCard` 步骤）
- `vscode-extension/test/gui/cdp.cjs`（复用既有的 workbench / Webview / DSH frame CDP 访问）

驱动只做用户级动作：Command Palette 输入、改 settings.json、真实点击 composer/菜单、
真实键入并发送 agent 消息、真实切换 VS Code 主题。断言读取：

- DSH 文档：`getComputedStyle` 的 `--dsw-*`、`data-ds-dark-theme`、`data-ds-theme-source`、
  `window.__dshTheme`（`__skillStudioThemeBridge` 兼容别名）的 mode/state；
- Webview shell：`#frame`、`.overlay`、`getComputedStyle(body)`；
- 扩展输出通道与 `skillStudio.dshChatDiagnostics` 报告。

复现命令（短路径副本）：

```powershell
cd C:\dsh-ui\vscode-extension
$env:CDP_PORT="9434"; $env:ACCEPT_REPO="C:\dsh-ui"
node test/gui/acceptance.cjs launch
node test/gui/acceptance.cjs preflight
node test/gui/acceptance.cjs themeLight
node test/gui/acceptance.cjs chatOpen
node test/gui/acceptance.cjs bridge
node test/gui/acceptance.cjs themeDark
node test/gui/acceptance.cjs themeComposer
node test/gui/acceptance.cjs themeConversation
node test/gui/acceptance.cjs themeMenu
node test/gui/acceptance.cjs themeOtherLight
node test/gui/acceptance.cjs themeSwitch
node test/gui/acceptance.cjs themeHighContrast
node test/gui/acceptance.cjs diagnostics
node test/gui/acceptance.cjs stop
```

单步运行会在本目录写 `rerun-<step>.json`；`all` 会写 `results.json`。

## 3. 必选截图

| 需求 | 文件 | 说明 | 结果 |
|---|---|---|---|
| SKILL Studio Light + 空白 Chat | `gui/theme-01-light-empty-chat.png` | 新会话空态、品牌 Composer、发送按钮 | PASS |
| SKILL Studio Light + 输入框及发送按钮 | `gui/theme-02-light-composer-send.png` | 有草稿时发送键启用且为品牌填充（`rgb(8,126,114)`） | PASS |
| SKILL Studio Light + 完整对话 | `gui/theme-03-light-conversation.png` | 真实 agent 回复 `BRAND_7` | PASS |
| SKILL Studio Light + 菜单/弹层 | `gui/theme-04-light-menu.png` | 打开模型选择菜单，`specific-menu` 中性表面 | PASS |
| 其他 VS Code 浅色主题 + DSH | `gui/theme-05-other-vscode-light.png` | `Default Light Modern`：基础文字跟随、品牌保持 `#087E72` | PASS |
| 实时切换前 | `gui/theme-06-switch-before-light.png` | SKILL Studio Light + 完整对话 | PASS |
| 实时切换后 / SKILL Studio Dark + 完整对话 | `gui/theme-07-switch-after-dark.png` | 同一 DSH 文档切到 Dark：品牌 `#2FB39C`、画布 `#15171b` | PASS |
| High Contrast + DSH | `gui/theme-08-high-contrast.png` | 纯黑画布/白字/对比边框，品牌不强制 | PASS |
| 工具调用卡片 | `gui/theme-10-light-tool-card.png` | 见 §6 剩余问题：本轮 agent 工具轮未在时限内产出可判定工具卡片，截图记录的是进行中的工具轮会话 | PARTIAL |
| 审批卡片 | `gui/theme-09-approval-card.png` | 仅在审批出现时生成；本轮未出现（见 §6） | N/A |

## 4. 诊断与数据

| 文件 | 内容 |
|---|---|
| `gui/diagnostics.json` | `channel=official-override-tokens`、`applied=88`、`revision=42`、`dropped=0`、`refused=null`、`ok=true`、`bridgeDeployed=true` |
| `gui/state-dark.json` | Dark 计算值：`bgBase #15171b`、`labelPrimary #e6ebf2`、`borderL1 #2c313a`、`brandPrimary #2FB39C`、`bubble #1F3A35`、`codeBlock #1e2126` |
| `gui/bridge-light.json` | Light 计算值 + bridge state（`applied=88`、`contractVersion=2.0`、`mode=managed`、`dropped=0`） |
| `gui/theme-composer-light.json` | 品牌/中性/Hover/Focus/发送键/菜单等实测值 |
| `gui/theme-other-light.json` | 其他浅色主题下的品牌与 base 对照 |
| `gui/theme-switch.json` | 切换前后品牌、画布、同一 `timeOrigin` |
| `gui/theme-high-contrast.json` | HC 下的 base/品牌/焦点实测值 |
| `gui/theme-conversation.txt` | 真实 agent 轮 transcript 末尾 |
| `gui/rerun-*.json` | 每步的最小断言记录 |

## 5. 结果汇总

| 步骤 | 结果 |
|---|---|
| preflight | **5/5** |
| themeLight | **1/1** |
| chatOpen | **3/3** |
| bridge | **6/6** |
| themeDark | **2/2** |
| themeComposer | **5/5** |
| themeConversation | **1/1** |
| themeMenu | **1/1** |
| themeOtherLight | **1/1** |
| themeSwitch | **1/1** |
| themeHighContrast | **1/1** |
| diagnostics | **2/2** |
| **合计** | **29/29 核心主题断言 PASS**（toolCard 另见 §6） |

关键证据：

- `applied=88` 只说明覆盖层应用成功，不作为视觉正确性的依据；视觉正确性由
  `themeComposer`/`themeConversation`/`themeOtherLight`/`themeSwitch`/`themeHighContrast`
  的实测 Token 值与截图共同证明。
- 品牌在**不同 VS Code 浅色主题**间保持 `#087E72`，而 `label-primary` 从 `#20314a`
  变为 Default Light Modern 的 `#3b3b3b` → 基础跟随 VS Code、品牌由 SKILL Studio 管理。
- 实时切换 Light→Dark 使用同一 DSH 文档（`timeOrigin` 相同），品牌 `#087E72 → #2FB39C`，
  画布 `#ffffff → #15171b`。
- 深色下品牌修复：真实 GUI 首轮发现 `brandPrimary` 仍为浅色 `#087E72`，修复"按 payload
  scheme 折叠 pair"后复测为 `#2FB39C`（见 `theme-switch.json` 与整改报告）。

## 6. 剩余问题（不影响 0.4.0 主题发布结论）

1. **工具调用卡片截图未取得可判定证据**：本轮 agent 工具轮在 50s+ 内持续 "Deep diving"，
   未在验收时限内形成可判定的 tool row/approval；`theme-10-light-tool-card.png` 记录的是
   该轮进行中的会话。主题 Token 层面工具卡片/代码块已由 `themeComposer` +
   `bridge`（`codeBlock=#f3f6f5`）验证；建议下一轮单独用确定性 tool 场景补图。
2. **审批卡片未出现**：DSH 受管实例在该 workspace 权限下未触发审批；需要专门的
   审批场景验证。
3. **DSH 空会话 hero 文案 `Into the Unknown`** 是上游 locale 字符串
   （`dsh-client-ui-conversation/src/client/locales.ts` → `hero.headline`），
   Theme API 不覆盖文案；改它需要上游修改或独立 locale/copy 插件，超出本轮范围。
4. **独立安装/发布未实现**：本轮仅保证 standalone 默认品牌代码路径可运行（单元测试覆盖），
   不做独立安装器/独立版本/发布（见 `docs/design/02-dsh-theme-productization.md`）。
