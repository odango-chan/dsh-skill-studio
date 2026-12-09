# DSH Theme Token 映射（0.4.0 主题整改）

> 单一真源：`dsh-companion/contract.cjs`；VS Code 侧只使用生成副本 `theme/dsh-theme-contract.cjs`
> （`npm run check` 在副本漂移时失败）。本文档是该契约的人类可读映射表，实现、测试与本文档的
> 优先级描述必须一致。

- Contract 版本：`2.0`；Payload 契约：`1.0`（冻结）。
- 校验基线：DSH `0.2.2-rc.5`，别名/专用 Token 共 155 个（证据：`docs/evidence/theme/dsh-0.2.2-rc.5-tokens.json`）。
- 规则数：88（brand 19 / neutral 26 / context 43）。

## 优先级

1. **High Contrast（最高优先）**：所有规则读取编辑器对比色（`hc` + `ids`），不强制品牌色；宿主省略 probe id 时使用 HC 专用语义 fallback（host contrast foreground/border/background），诊断标记为 fallback，不回退普通 Light/Dark palette 或品牌 accent。
2. **品牌 / 品牌中性规则**：不受 VS Code `button.background` / `focusBorder` 影响，Light/Dark 各一套固定品牌值。
3. **Context 规则**：跟随 VS Code 解析后的 `--vscode-*` 值（基础画布、面板、文字、边框、语义状态、代码块、菜单、滚动条等）。
4. **用户 `extraTokens`**：普通 Light/Dark 下最后应用、覆盖以上默认值；**High Contrast 下不得覆盖任何由 HC 规则管理的 Token**（88 条映射 Token），只能扩展 HC 未管理的 DSH Token；被抑制的条目在诊断中报告。仅接受已校验的 DSH Token 名与合法颜色字面量。

## Brand Palette

| key | Light | Dark | 用途 |
|---|---|---|---|
| accent | #0C8E7B | #2FB39C | 品牌强调（brand-primary / business-primary / info-fill 等） |
| primary | #087E72 | #2FB39C | 主按钮/发送按钮填充 |
| hover | #056D64 | #28A08B | 主按钮 Hover |
| active | #045A53 | #228C7A | 按下态（可供扩展） |
| ink | #0B7165 | #7FD9C4 | 品牌可读文字（Preview 标签、brand-text） |
| onColor | #FFFFFF | #0B1714 | 品牌填充上的前景色 |
| selected | #E5F6EF | #1F3A35 | 选中/用户气泡/品牌浅底 |
| subtle | #F0F6F4 | #1D2326 | 工具栏/次要按钮/ghost 填充 |
| subtleHover | #E3F1EC | #232D2A | 工具栏 Hover |
| module | #F5F9F7 | #1B1E24 | Composer/模块表面 |
| card | #F7F9F8 | #1E2426 | 工具/计划卡片 |
| cardHover | #EFF4F2 | #242C2E | 卡片 Hover |
| selector | #EDF3F0 | #262E31 | 选择器 chip |
| bubble | #F0F6F4 | #1F3A35 | 用户消息气泡 |
| dimmed | #C7E3DC | #274740 | 主按钮禁用 |
| focus | #31A795 | #2FB39C | Focus/选中边框 |
| link | #087E72 | #3FC9B0 | 品牌链接 |
| floatingFill | #FFFFFF | #23292B | 悬浮按钮 |
| floatingHover | #F0F6F4 | #2B3431 | 悬浮按钮 Hover |
| hoverWash | rgba(12, 142, 123, 0.08) | rgba(47, 179, 156, 0.14) | 半透明 Hover |
| hoverWashAccent | rgba(12, 142, 123, 0.16) | rgba(47, 179, 156, 0.22) | 强半透明 Hover |
| activeWash | rgba(12, 142, 123, 0.14) | rgba(47, 179, 156, 0.20) | 半透明 Active |
| shimmer | rgba(12, 142, 123, 0.38) | rgba(47, 179, 156, 0.45) | 思考 shimmer |
| shimmerFaint | #7FBFB3 | #2A7A6D | 思考 shimmer 淡色 |
| neutralInline | #EFF4F2 | #20262A | 行内代码背景 |
| neutralPlaceholder | #E6EDEA | #1A1F22 | 占位/代码段背景 |
| neutralBlock | #F3F6F5 | #1B1F23 | 代码块中性背景 |
| neutralBlockBanner | #EBF0EE | #171A1E | 代码块标题栏中性背景 |
| tile | rgba(240, 246, 244, 0.6) | rgba(255, 255, 255, 0.05) | 卡片叠层 |
| switchThumb | #FFFFFF | #E6EBF2 | 开关滑块 |

## Token 规则

### 品牌（brand）

| DSH Token | 来源 | HC fallback ids | 普通规则 ids |
|---|---|---|---|
| `--dsw-alias-brand-primary` | brand:primary | button.background, focusBorder | button.background, activityBarBadge.background, focusBorder |
| `--dsw-alias-brand-primary-invert` | brand:onColor | button.foreground | button.foreground |
| `--dsw-alias-brand-primary-new-colorprimary-new-color` | brand:primary | button.background | button.background |
| `--dsw-alias-brand-text` | brand:ink | button.background | button.background, textLink.foreground |
| `--dsw-alias-button-primary-fill` | brand:primary | button.background | button.background |
| `--dsw-alias-button-primary-hover` | brand:hover | button.hoverBackground | button.hoverBackground |
| `--dsw-alias-button-primary-dimmed` | brand:dimmed | button.secondaryBackground | button.secondaryBackground |
| `--dsw-alias-button-info-fill` | brand:primary | button.background | button.background |
| `--dsw-alias-button-info-hover` | brand:hover | button.hoverBackground | button.hoverBackground |
| `--dsw-alias-border-selected` | brand:focus | focusBorder | focusBorder |
| `--dsw-alias-link` | brand:link | textLink.foreground | textLink.foreground, editorLink.activeForeground |
| `--dsw-alias-state-business-primary` | brand:primary | focusBorder, editorInfo.foreground | focusBorder, editorInfo.foreground |
| `--dsw-alias-state-business-tertiary` | brand:selected | editorWidget.background | editorInfo.foreground |
| `--dsw-alias-label-deep-diving` | brand:primary | foreground | foreground |
| `--dsw-alias-label-deep-diving-shimmer` | brand:shimmerFaint | foreground | foreground |
| `--dsw-alias-label-shimmer` | brand:shimmer | foreground | foreground |
| `--dsw-specific-bubble-highlight` | brand:selected | list.activeSelectionBackground | list.activeSelectionBackground |
| `--dsw-specific-sidebar-nav-item-active-accent` | brand:selected | list.activeSelectionBackground | list.activeSelectionBackground |
| `--dsw-specific-sidebar-right-flash` | brand:primary | activityBarBadge.background | activityBarBadge.background |

### 品牌中性（neutral）

| DSH Token | 来源 | HC fallback ids | 普通规则 ids |
|---|---|---|---|
| `--dsw-alias-label-primary-bluish` | neutral:ink | foreground | foreground |
| `--dsw-specific-bubble` | neutral:bubble | editorWidget.background | list.inactiveSelectionBackground, editorWidget.background |
| `--dsw-alias-button-tool-bar-fill` | neutral:subtle | button.secondaryBackground | button.secondaryBackground, editorWidget.background |
| `--dsw-alias-button-tool-bar-hover` | neutral:subtleHover | toolbar.hoverBackground | toolbar.hoverBackground, list.hoverBackground |
| `--dsw-alias-button-floating-fill` | neutral:floatingFill | editorWidget.background | editorWidget.background |
| `--dsw-alias-button-floating-hover` | neutral:floatingHover | list.hoverBackground | list.hoverBackground |
| `--dsw-alias-button-ghost-active-fill` | neutral:subtle | list.activeSelectionBackground | list.activeSelectionBackground |
| `--dsw-alias-button-ghost-active-hover` | neutral:subtleHover | list.hoverBackground | list.hoverBackground |
| `--dsw-alias-button-ghost-active-border` | neutral:focus | focusBorder | focusBorder |
| `--dsw-alias-card-fill` | neutral:card | editorWidget.background | editorWidget.background |
| `--dsw-alias-card-fill-hover` | neutral:cardHover | list.hoverBackground | list.hoverBackground |
| `--dsw-alias-card-tile-fill` | neutral:tile | editorWidget.background | editorWidget.background |
| `--dsw-alias-bg-module-platform` | neutral:module | editorWidget.background | editorWidget.background |
| `--dsw-specific-selector` | neutral:selector | dropdown.background | dropdown.background, input.background |
| `--dsw-specific-tip` | neutral:subtle | editorWidget.background | editorWidget.background |
| `--dsw-specific-sidebar-nav-item-active` | neutral:subtle | list.activeSelectionBackground | list.inactiveSelectionBackground |
| `--dsw-alias-switch-thumb` | neutral:switchThumb | button.foreground | button.foreground |
| `--dsw-alias-interactive-bg-hover` | neutral:hoverWash | list.hoverBackground | list.hoverBackground |
| `--dsw-alias-interactive-bg-hover-accent` | neutral:hoverWashAccent | list.hoverBackground | list.hoverBackground |
| `--dsw-alias-interactive-bg-active` | neutral:activeWash | list.activeSelectionBackground | list.activeSelectionBackground |
| `--dsw-alias-interactive-bg-hover-solid` | neutral:subtle | list.hoverBackground | list.hoverBackground |
| `--dsw-alias-markdown-inline-code` | neutral:neutralInline | editor.background | editor.background |
| `--dsw-alias-markdown-placeholder` | neutral:neutralPlaceholder | editor.background | editor.background |
| `--dsw-alias-markdown-tag` | neutral:subtle | editorWidget.background | editorWidget.background |
| `--dsw-alias-markdown-code-segment-selected` | neutral:floatingFill | editorWidget.background | editorWidget.background |
| `--dsw-alias-markdown-code-segment-unselected` | neutral:neutralBlock | editorGroupHeader.tabsBackground | editorGroupHeader.tabsBackground, editorWidget.background |

### 跟随 VS Code（context）

| DSH Token | 来源 | HC fallback ids | 普通规则 ids |
|---|---|---|---|
| `--dsw-alias-bg-base` | context | editor.background | editor.background |
| `--dsw-alias-bg-layer-1` | context | sideBar.background | sideBar.background |
| `--dsw-alias-bg-layer-2` | context | editorWidget.background | editorWidget.background, sideBar.background |
| `--dsw-alias-bg-layer-3` | context | editorHoverWidget.background | editorHoverWidget.background, editorWidget.background |
| `--dsw-alias-bg-overlay` | context | notifications.background | notifications.background, editorWidget.background |
| `--dsw-alias-bg-skeleton` | context | editorWidget.background | editorWidget.background |
| `--dsw-alias-border-l1` | context | contrastBorder, panel.border | panel.border, sideBar.border |
| `--dsw-alias-border-l2` | context | contrastBorder, panel.border | sideBar.border, panel.border |
| `--dsw-alias-border-l2-darkmode-thin` | context | contrastBorder, panel.border | sideBar.border, panel.border |
| `--dsw-alias-border-l3` | context | contrastBorder, editorGroup.border | editorGroup.border, panel.border |
| `--dsw-alias-border-l4` | context | contrastBorder, editorWidget.border | editorWidget.border, panel.border |
| `--dsw-alias-label-primary` | context | foreground | foreground, editor.foreground |
| `--dsw-alias-label-primary-dimmed` | context | foreground | foreground, editor.foreground |
| `--dsw-alias-label-primary-foreground` | context | button.foreground | button.foreground, editor.background |
| `--dsw-alias-label-primary-inverted` | context | editor.background | editor.background, sideBar.background |
| `--dsw-alias-label-secondary` | context | foreground | descriptionForeground, foreground |
| `--dsw-alias-label-tertiary` | context | descriptionForeground | disabledForeground, descriptionForeground |
| `--dsw-alias-label-caption` | context | descriptionForeground | descriptionForeground, foreground |
| `--dsw-alias-label-dimmed` | context | disabledForeground | disabledForeground, descriptionForeground |
| `--dsw-alias-label-on-color` | context | button.foreground | button.foreground, editor.background |
| `--dsw-alias-state-error-primary` | context | errorForeground | errorForeground, editorError.foreground |
| `--dsw-alias-state-success-primary` | context | gitDecoration.addedResourceForeground | gitDecoration.addedResourceForeground, terminal.ansiGreen |
| `--dsw-alias-state-warn-primary` | context | editorWarning.foreground | editorWarning.foreground, list.warningForeground |
| `--dsw-alias-state-warn-label` | context | editorWarning.foreground | editorWarning.foreground, list.warningForeground |
| `--dsw-alias-state-idle-primary` | context | disabledForeground | disabledForeground, descriptionForeground |
| `--dsw-alias-markdown-code-block` | context | textCodeBlock.background, editor.background | textCodeBlock.background, editorWidget.background |
| `--dsw-alias-markdown-code-block-banner` | context | editorGroupHeader.tabsBackground | editorGroupHeader.tabsBackground, editorWidget.background |
| `--dsw-alias-markdown-citation` | context | editorWidget.background | editorWidget.background, editor.background |
| `--dsw-alias-menu-group-header-fill` | context | menu.background | menu.background, editorWidget.background |
| `--dsw-alias-menu-icon` | context | foreground | foreground, menu.foreground |
| `--dsw-alias-tooltip-bg` | context | editorHoverWidget.background | editorHoverWidget.background, editorWidget.background |
| `--dsw-alias-tooltip-label` | context | editorHoverWidget.foreground | editorHoverWidget.foreground, foreground |
| `--dsw-specific-menu` | context | menu.background | menu.background, editorWidget.background |
| `--dsw-menu-surface-fill` | context | menu.background | menu.background, editorWidget.background |
| `--dsw-specific-input-major` | context | input.background | input.background, editorWidget.background |
| `--dsw-specific-sidebar-fill` | context | sideBar.background | sideBar.background |
| `--dsw-alias-bg-document-preview` | context | editor.background | editorWidget.background, editor.background |
| `--dsw-alias-label-document-preview` | context | foreground | descriptionForeground, foreground |
| `--dsw-alias-bg-document-selection` | context | editor.selectionBackground | editor.selectionBackground |
| `--dsw-alias-scrollbar-bg-l1` | context | scrollbarSlider.background | scrollbarSlider.background |
| `--dsw-alias-scrollbar-bg-l2` | context | scrollbarSlider.background | scrollbarSlider.background |
| `--dsw-alias-scrollbar-hover-l1` | context | scrollbarSlider.hoverBackground | scrollbarSlider.hoverBackground, scrollbarSlider.background |
| `--dsw-alias-scrollbar-hover-l2` | context | scrollbarSlider.hoverBackground | scrollbarSlider.hoverBackground, scrollbarSlider.background |

## 已知上游空缺（不映射，记录在案）

- `--dsw-alias-separator-primary`：被 DSH 组件引用但 DSH 0.2.2-rc.5 未定义，属于上游空缺，本仓不为它发明值。
- `--dsw-alias-fill-l1`：被 DSH 组件引用但 DSH 0.2.2-rc.5 未定义，属于上游空缺，本仓不为它发明值。
- `--dsw-alias-fill-l2`：被 DSH 组件引用但 DSH 0.2.2-rc.5 未定义，属于上游空缺，本仓不为它发明值。
- `--dsw-alias-scrollbar-thumb-l1` / `--dsw-alias-scrollbar-thumb-hover-l1`：0.4.0 之前的错误拼写，已替换为真实的 `scrollbar-bg-l1/l2`、`scrollbar-hover-l1/l2`。
- DSH toast / hovercard / JSON-tree / diff / chart 等专有语义色保持 DSH 默认，避免为了“统一品牌”过度染色。

