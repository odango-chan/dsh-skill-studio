# DSH Theme 产品化边界与统一主题设计（0.4.0 主题整改）

- 状态：IMPLEMENTED（视觉整改）；产品化拆分：DRAFT（本轮不实施）
- 关联：Issue #19「DSH Theme 独立化方向」、PR #18（0.4.0 UI 收敛基线）
- 适用版本：SKILL Studio for VS Code `0.4.0`，DSH `0.2.2-rc.5`（`9c2670d3bce5275e0d1610272958121af87787bb`）

> **范围声明：本轮目标是 DSH Chat 的主题视觉整改，不是主题插件产品化。**
> 本文记录架构边界、统一主题契约与演进方向，但本轮**不**拆仓库、不发布独立插件、
> 不实现独立安装器、不独立版本化。代码组织只做"未来可抽离"的最小准备。

## 1. 纠偏后的定位

| 角色 | 定位 | 本轮交付 |
|---|---|---|
| **DSH Theme** | 未来独立、可复用、可单独分发的 DSH Client Plugin；拥有品牌定义、语义分工、Token 映射、应用与恢复、生命周期 | 主题定义已收敛到单一契约文件，并具备 standalone 默认品牌路径；**不做**发布/安装器 |
| **SKILL Studio** | VS Code Extension，DSH Theme 的**集成方**：启动/托管 DSH、部署并加载 DSH Theme、采集 VS Code 主题上下文、传递动态配置 | 继续用已验证的 `--patch` loader overlay 部署同一个主题包 |
| **VS Code** | 基础外观来源：画布、面板、正文/次级文字、边框、字体字号、系统控件 | 原样跟随，不被品牌覆盖 |

关键原则：**DSH Theme 是独立产品，SKILL Studio 是它的集成方，而不是它的唯一运行环境。**

## 2. 统一 Theme Contract

### 2.1 单一真源

```
vscode-extension/dsh-companion/contract.cjs        ← 唯一可编辑的主题定义（DSH 侧）
        │
        ├── scripts/build-theme.mjs ──► dsh-companion/client.js
        │       （把 contract 内联进可部署的 DSH client bundle；
        │         同时生成 standalone 默认品牌层与管理态 payload 处理）
        │
        └── scripts/build-theme.mjs ──► theme/dsh-theme-contract.cjs
                （VS Code 扩展侧消费的生成副本；never hand-edit）
```

- `npm run check` 先执行 `build-theme.mjs --check`，生成物与真源不一致即 CI 失败。
- 单元测试断言 `theme/dsh-theme-contract.cjs` 与 `dsh-companion/contract.cjs` 字节一致，
  并执行生成物里的 standalone/管理态行为。
- 因此 VS Code 扩展**不拥有第二套品牌色定义**；它只提供 VS Code 上下文。

### 2.2 契约内容（`CONTRACT_VERSION = 2.0`）

| 部分 | 内容 |
|---|---|
| Brand Palette | Light/Dark 两套品牌值（`BRAND_PALETTE`），含主色、按钮、Hover、选中、Focus、链接、气泡、中性品牌表面 |
| Semantic Colors | 不新建一套：success/error/warning 仍由宿主主题的语义 id 驱动（High Contrast 亦然） |
| Token Rules | 88 条：brand 19 / neutral 26 / context 43；每条带 `hc`/`ids` fallback |
| Allow-list | DSH `0.2.2-rc.5` 实际定义的 155 个 alias/specific/menu-surface Token（证据见 `docs/evidence/theme/dsh-0.2.2-rc.5-tokens.json`） |
| Theme Application（颜色主题） | 颜色主题只调用官方 `ctx.theme.overrideTokens(source, { light, dark })` 应用；不自行注入 CSS 规则、不写颜色 DOM 样式；不接管 DSH 的 color-token 所有权 |
| Theme Application（字体与生命周期，受限例外） | 字体是受限例外：只写入约定的 DSH 字体 CSS 自定义属性（`--dsh-content-font-size` / `--dsh-code-font-size` / font family）；首次写入前快照原值、priority 与是否存在；sync-off 与 dispose 时恢复；只清理 Companion 自己拥有的属性，绝不删除 DSH ThemePresenter 维护的值；presenter 属性（`data-ds-dark-theme` / `data-ds-theme-source`）与 `color-scheme` 只在受管模式设置，standalone 不触碰 |
| Theme Lifecycle | 一层一 source、重复 apply 替换；`theme-clear` 移除并恢复 DSH 原生主题；不使用会持久化 Profile 的 API |
| Typography Lifecycle | 与「Theme Application（字体与生命周期，受限例外）」同一约束：只覆盖 Companion 实际写过的 `--dsh-content-font-size` / `--dsh-code-font-size` / family 变量；首次写入前快照原值、priority 与是否存在，`fonts: null` 与 dispose 共用同一恢复机制；只清理 Companion 拥有的属性，DSH ThemePresenter 自身写入的 terminal/family 值不被删除；presenter 属性与 `color-scheme` 只在受管模式设置 |
| Payload | `schemaVersion "1.0"` 冻结：`source/revision/themeKind/dark/highContrast/colors/tokens/fonts`；消息 **envelope**（真实父窗口 source / 浏览器祖先 origin 锚点 / 声明的 parent origin / per-instance nonce）对 apply 与 clear 共用且不可绕过，payload 校验不依赖 envelope 之外的信任 |

### 2.3 分辨率优先级

1. **High Contrast（最高优先）**：所有规则改用编辑器对比色（`hc` + `ids`）；宿主省略 probe id 时使用 HC 专用语义 fallback（host contrast foreground/border/background），并在诊断中标记为 fallback，绝不回退普通 Light/Dark palette 或品牌 accent。
2. **Brand / Neutral 规则**：固定 SKILL Studio 值，不跟随 VS Code `button.background` / `focusBorder`。
3. **Context 规则**：跟随 VS Code 解析后的 `--vscode-*`（基础外观与语义色）。
4. **`extraTokens`**：普通 Light/Dark 下最后应用、覆盖以上默认值；**High Contrast 下不得覆盖任何由 HC 规则管理的 Token**（88 条映射 Token），只可扩展 HC 未管理的 DSH Token；被抑制的条目进入诊断。

## 3. 统一主题设计规范

### 3.1 分工

- **VS Code 负责基础主题**：`editor.background`、`sideBar.background`、`editorWidget.background`、
  `foreground`/`descriptionForeground`、`panel.border` 系列、`menu.*`、`input.*`、
  `textCodeBlock.background`、`scrollbarSlider.*`、编辑器字体/字号、`editor.fontSize`。
- **SKILL Studio 负责品牌**：品牌主色、主按钮、Hover/Active、Focus、品牌链接、选中态、
  品牌相关气泡/交互强调、品牌可读文字。
- **语义色独立**：success/error/warning/info 使用宿主题语义 id 或 DSH 语义 Token，不整体染绿。
- **High Contrast 优先可读性/可访问性**，不强行品牌色。

### 3.2 品牌基准（复用 0.4.0 既有色，不新造配色）

| 用途 | Light | Dark |
|---|---|---|
| 品牌绿（accent） | `#0C8E7B` | `#2FB39C` |
| 主按钮（primary） | `#087E72` | `#2FB39C` |
| 按钮 Hover | `#056D64` | `#28A08B` |
| 选中背景 | `#E5F6EF` | `#1F3A35` |
| 浅色交互背景 / 工具栏 | `#F0F6F4` | `#1D2326` |
| 主要文字（跟随 VS Code） | `#20314A` | `#E6EBF2` |
| 边框（跟随 VS Code） | `#E1E7EF` | `#2C313A` |
| 基础背景（跟随 VS Code） | `#FFFFFF` | `#15171B` |
| 面板背景（跟随 VS Code） | `#FFFFFF` | `#1B1E24` |

完整 31 个 palette key 与 88 条规则见 [03-theme-token-mapping.md](03-theme-token-mapping.md)。

### 3.3 组件覆盖（对应整改范围）

| # | 范围 | 关键 Token |
|---|---|---|
| 1 | 空白欢迎页 | `label-primary`、`label-primary-bluish`（改品牌 ink）、`state-business-tertiary`、`bg-base` |
| 2 | 用户消息气泡 | `specific-bubble`（Light `#F0F6F4` / Dark `#1F3A35`） |
| 3 | Agent 回复区域 | `label-primary/secondary/caption`、markdown 系列 |
| 4 | 输入框/Composer | `specific-input-major`（跟随 `input.background`）、`bg-module-platform`、`interactive-*` |
| 5 | 发送按钮及禁用 | `button-info-fill/hover`（DSH 的发送键=info fill，改为品牌）、`label-on-color`、`button-primary-dimmed` |
| 6 | 工具栏/Hover | `button-tool-bar-fill/hover`、`interactive-bg-hover(-solid)` |
| 7 | 顶部标题/标签 | `label-primary/secondary/caption`、`menu-icon` |
| 8 | Preview 标签 | `state-business-*`（品牌）、`label-primary-bluish`（品牌 ink）、`bg/label-document-preview` |
| 9 | 菜单/下拉/弹层 | `specific-menu`、`menu-surface-fill`、`menu-group-header-fill`、`bg-overlay`、`border-l3/l4` |
| 10 | 工具调用卡片 | `markdown-code-block`（中性）、`card-fill(-hover)`、`label-*` |
| 11 | 审批卡片 | `specific-input-major`、`interactive-bg-hover-danger`、`state-warn/error-*` |
| 12 | 代码块/Markdown | `markdown-code-block(-banner)`（跟随、中性）、`markdown-inline-code/placeholder/tag`（品牌中性）、`citation`、code segments |
| 13 | 选中/Focus | `border-selected`、`state-business-primary`、`interactive-bg-active` |
| 14 | Tooltip/通知 | `tooltip-bg/label`、`bg-overlay`；toast 保持 DSH 默认（深色 toast 设计） |
| 15 | 滚动条/辅助控件 | 真实 `scrollbar-bg-l1/l2`、`scrollbar-hover-l1/l2`（修复旧拼写） |

### 3.4 浅色主题"去蓝灰"专项

| 症状 | 根因 | 修复 |
|---|---|---|
| 部分控件仍蓝灰 | `label-primary-bluish`/`bg-module-platform`/`interactive-bg-hover-solid` 未映射，沿用 DSH 默认 bluish 调色板 | 映射为品牌 ink / 品牌中性表面 |
| 次要按钮、工具栏不统一 | `button-tool-bar-fill` 取 `button.secondaryBackground`，SKILL Light 里是冷蓝 `#EDF3F9` | 品牌中性 `#F0F6F4` + 主题 JSON 改为同一色 |
| 代码块冷蓝 | `markdown-code-block` 取 `textCodeBlock.background`，SKILL Light 为 `#EDF3F9`；且 `markdown-inline-code` 被错映射到前景绿 | 主题 JSON 改中性 `#F3F6F5`；inline-code 改中性背景规则 |
| 换 VS Code 主题品牌跟着变 | brand 规则取 `button.background`/`focusBorder` | brand/neutral 规则改为固定品牌值 |
| 深色下品牌仍是浅色 | 托管态 pair 由 DSH 自己的 scheme 选槽，与嵌入 shell 设置的 presenter 属性不一致 | 托管 apply 前按 payload `dark` 收敛 pair（真实 GUI 回归发现并修复） |

## 4. 两种使用场景

### 4.1 独立 DSH（未来目标，本轮已有代码路径）

- `window.parent === window` → `mode: "standalone"`。
- 启动即应用 `standaloneOverrides()`：**只**包含 brand + neutral 规则，`{light,dark}` 双槽固定品牌值。
- 不应用任何 context 规则，因此 DSH 自己的基础调色板、文字与语义色保持不变。
- 不设置 `data-ds-dark-theme` / `data-ds-theme-source`，DSH presenter 保持所有权。
- 不依赖 VS Code、不依赖 SKILL Studio；dispose/clear 可移除品牌层。

> 说明：本轮只提供**可脱离 VS Code 运行的主题层**，不提供独立安装/发布机制。

### 4.2 VS Code 受管 DSH（当前 0.4.0 交付）

- SKILL Studio 启动受管实例，把 `dsh-companion` 部署到实例目录，通过 `--patch` overlay 加载。
- Webview shell 在渲染后的文档里读取 `--vscode-*` 与字体，按同一契约生成 payload。
- companion 先校验消息 **envelope**（真实父窗口 source、浏览器维护的祖先 origin 锚点、声明的 parent origin、per-instance nonce；apply 与 clear 走同一套校验，managed 模式未配置 nonce 时整体 fail-closed），再校验 payload（schema/source/revision/themeKind/token allow-list/颜色字面量），
  按 payload 的 `dark` 折叠 pair 后调用 `overrideTokens`，并维护 presenter 属性、字体变量与清理。
- nonce 的实际传递：DSH 0.2.2-rc.5 不把 Loader row `config` 交给 client half（`ClientEntries.create()` 只传 `{ name: id }`，boot graph 也没有 config 字段）；companion 的 Host half 因此使用官方 `webserver/index-inject` 事件把同一 per-instance nonce 以结构化 `global` row 注入页面，client half 读取后真实执行 nonce 比较。nonce 由平台 CSPRNG（`crypto.getRandomValues`，32 字节 hex）生成，不使用 `Math.random`；nonce 不进入 URL/日志/诊断值。
- parent origin 的实际校验：payload 的 `parentOrigin` 不是可信来源，只是发送方声明；expected origin 来自浏览器维护的 `location.ancestorOrigins[0]`（见 4.3）。
- 切换 VS Code 主题：shell 重新测量并推送新 revision；同一 DSH 文档、无重载、无状态残留。

### 4.3 parent origin 信任边界（P3-02 收尾）

`parentOrigin` 是消息 payload 中由**发送方提供**的字段。把它自身当作可信来源，等于让伪造者自证；只要求“必填”但仅与 `event.origin` 比较，也只能证明“发送方的自述与浏览器对同一发送者的记录一致”，一个有意的伪造者可以在两个字段里填同一个值。因此先调查真实加载链，再决定最小正确方案。

真实加载链（已验证）：

- shell 是 VS Code Webview 文档，URL 为 `vscode-webview://<webview-id>`（Desktop）；DSH 是被 shell 用 `<iframe>` 嵌入的 **loopback** 页面 `http://127.0.0.1:<port>/`，两者跨 origin。
- `event.source`、`event.origin` 由浏览器赋值：前者是真正发送消息的 WindowProxy，后者是该窗口当前文档的 origin；页面脚本无法让 `event.source === window.parent` 与一个不同的 `event.origin` 同时成立（除非在 DSH 文档内派发合成事件，而该文档内的脚本本来就能直接读 nonce / 调用同文档诊断入口）。
- extension host 不知道 Webview 随机生成的 origin：`webview.cspSource` 只是 CSP source，不是文档 origin，也没有 API 能预先取得它。
- 浏览器提供唯一可预先确定的预期值：`location.ancestorOrigins[0]`。它由浏览器根据当前祖先浏览上下文维护，消息发送方无法覆盖，也不是 extension host 预置常量。

| 值 | 来源 | 信任结论与用途 |
|---|---|---|
| `event.source` | 浏览器 | 可信。必须等于 `window.parent` 且 `window.parent !== window`，排除嵌套 frame、其他窗口和顶层自投 |
| `event.origin` | 浏览器 | 可信，但它只是“实际发送者 origin”，不是预期值；必须与祖先锚点一致 |
| `location.ancestorOrigins[0]` | 浏览器维护的祖先链 | **可信的预期父窗口 origin**；作为 origin 比较的唯一锚点 |
| payload `parentOrigin` | 发送方自述 | **不可信**，只是协议声明；必须存在、非空且等于祖先锚点才接受 |
| per-instance nonce | extension host 经官方 `webserver/index-inject` 注入 | 主认证能力；泄露 nonce 的页面即使正确声明自身 origin 也无法绕过 nonce |

最终方案（fail-closed，apply 与 clear 完全共用）：

1. `event.source === window.parent` 且 `window.parent !== window`；
2. 读取 `location.ancestorOrigins[0]`；API 缺失或值为 opaque `"null"` 时拒绝 `origin-unverifiable`，**不**退回到“相信声明”或“只比较 event.origin”；
3. `event.origin` 必须等于该祖先 origin；
4. payload `parentOrigin` 必须存在、非空、且等于该祖先 origin；缺失/空/错误一律拒绝 `origin`；
5. `validateEnvelope(data, expectedNonce, expectedParentOrigin)` 对 apply 与 clear 共用上述 origin 门与 nonce；managed 模式无 nonce 整体 fail-closed；
6. 所有拒绝统一走 `refuse()`：不推进 revision、不安装/替换/撤销 Token 层、不写 presenter 属性、不调用 disposer、不回显被拒绝值，只回一条拒绝诊断；
7. origin 锚点是纵深防御，nonce 仍是主认证；没有把 `parentOrigin` 升级成可信来源，也没有为了“形式上必填”增加一套重复校验——平台确实提供了浏览器维护的预期 origin，所以用真实锚点替换了原先的自述比较。

受管 DSH Chat 只存在于 VS Code Desktop 的 Chromium/Electron Webview（Web 扩展宿主注册的是 unavailable 命令，不创建受管 iframe），因此 `ancestorOrigins` 在该场景可用；未来若出现没有该 API 的宿主，桥接会 fail-closed，而不是降级为信任发送方声明。

## 5. 独立安装 vs 受管加载（边界调查结论）

| 方式 | 现状 | 本轮处理 |
|---|---|---|
| `dsh plugin add`（独立安装） | 会修改 **用户 Profile**，破坏每窗口独立 `DSH_HOME` 隔离；本轮未验证独立安装链路 | **不做**。记录为后续产品化调查项 |
| `--patch` loader overlay（受管） | 已验证：不写用户 Profile、不装全局插件、按实例部署、版本/身份校验 | 保持现状，继续使用 |
| 独立 DSH 直接加载 | 未来需要独立包身份、安装器与版本兼容矩阵 | **不做**；本轮只保证 client bundle 具备 standalone 行为 |

## 6. 演进路线

| 阶段 | 内容 | 状态 |
|---|---|---|
| 本轮 | 单一主题契约 + 生成副本 parity 检查；品牌/语义/中性拆分；Light/Dark/HC 视觉整改；真实 GUI 验收；standalone 默认品牌代码路径 | ✅ 本轮 |
| 下一轮 | 独立包身份/版本/发布流程；独立安装器与 Profile 隔离验证；DSH 版本→Token 清单自动校验；可选文案/本地化覆盖调研（`hero.headline` 等） | ⏳ 建议 |
| 之后 | 独立仓库/Marketplace（若需要）；多 DSH 版本兼容矩阵；主题扩展点（用户自定义 palette） | 📋 方向 |

## 7. 结论：当前 Companion 是否具备独立产品化的合理架构基础？

**具备基础，但还不是完整独立产品。**

已具备：

1. 颜色主题只使用官方 `ctx.theme` 服务（`overrideTokens`/`inspectTokens`），不注入 CSS 规则、不改上游；字体与 presenter 生命周期是受限例外（只写约定的 DSH 字体变量、只清理自己拥有的属性、standalone 不触碰 presenter 属性）；
2. browser half 无 `vscode` import，也不依赖扩展进程；
3. 主题定义已从"扩展里的两份逻辑"收敛为 DSH 侧单一契约，扩展仅消费生成副本；
4. payload 1.0、nonce/origin/allow-list/生命周期边界已验证；nonce 由平台 CSPRNG 生成，并通过官方 `webserver/index-inject` 通道真实生效；`skill-studio/theme` 与 `skill-studio/theme-clear` 共用同一 envelope 校验（正确 nonce + 正确浏览器祖先 origin 通过；错误/缺失/空 nonce、错误/缺失/空 parentOrigin、与 `location.ancestorOrigins[0]` 不一致的 event origin 均被拒绝且不改变当前主题），origin 锚点来自浏览器而非消息自述；
5. standalone 模式已能只靠 contract 应用品牌默认值。

仍缺少（本轮明确不做）：

1. 独立包身份与独立版本号（当前仍随扩展 `0.4.0` 部署）；
2. 不依赖 `--patch` 的独立安装/升级/卸载机制与 Profile 隔离验证；
3. DSH 版本升级时的 Token 契约兼容矩阵与自动巡检；
4. 文案/本地化扩展点（例如空会话 hero 文案）不在 Theme API 内；
5. 独立发布所需的 marketplace/签名/文档流程。

## 8. 验证与证据

- 自动化：`vscode-extension/test/unit/appearance.cjs`（101 项，含字体所有权、HC fallback、extraTokens 优先级、apply/clear 共用 envelope/nonce、CSPRNG 非 Math.random、P3-02 浏览器祖先 origin 信任锚点与拒绝不变量）+ `test/unit/tool-evidence.cjs`（10 项工具卡片 false-positive 负向用例）+ 生成物 parity + DSH Token 证据断言。
- 真实 GUI：`docs/evidence/theme/gui/`（必选场景截图 + JSON/诊断；本轮 54/54 断言，含真实 Chromium `location.ancestorOrigins[0]` 与 apply/clear 缺失/空/错误/伪造 origin 的 fail-closed 证据）。
- 整改报告：`docs/evidence/theme/remediation-report.md`。
- Token 映射：`docs/design/03-theme-token-mapping.md`。

