# SR-001：DSH Plugin / Host-Client 集成

> 版本：0.1.4 · 状态：DRAFT · 创建日期：2026-12-02  
> 上游 IR：IR-001 · 设计依据：总体架构 §2；ADR-0001  
> 目标仓：odango-chan/dsh-skill-studio

功能设计见[F00 DSH Platform Integration](../FD/F00%20DSH%20Platform%20Integration.md)。

## 目标
建立可由 DeepSeek Harness 安装和加载的 Skill Studio Plugin/Bundle，复用 DSH Agent、Session、Tool、Workspace 和 UI Slot 扩展机制。

## 范围
- **Host package** 导出 Cordis 插件，由 Host 装载；通过 Cordis service injection 获取 Workspace/Session 相关服务，提供 Workspace 绑定及手工编辑保存接口。Agent 文件操作由 DSH 原生会话提供。
- **Client package** 声明 `dsh.client`（Web）并导出 `./client`。浏览器经 Host 传输访问 Studio API，并通过注入的 Slots 服务注册 `sidebar.panellist` 项与 root `main` keyed slot 内容。两者使用同一个稳定 id `dsh-skill-studio`。
- **唯一 Bundle package** `@odango-chan/dsh-skill-studio` 通过 `package.json` 的 `.` 与 `./client` 入口分别暴露 Host / Client，并在同一 `cordis.patch.yml` 中注册 SKILL Studio 与 CA Agent Preset。产物位于 `lib/`，`ca-skill-author` 随包提供；不依赖第二套独立 Host / Client 包。Cordis activation 以服务注入为准，固定版 Web Profile 安装验收继续覆盖。
- 建立插件启停、卸载和错误诊断的最小验证。

## 非目标
不实现通用 Agent Loop；不复制 DSH Session、Tool、Workspace 或权限系统；不将 CA Skill Runtime 当成 DSH Agent；不承诺兼容未来所有 DSH 版本。

## 依赖
DSH 0.2.2-rc.5 / commit `9c2670d3bce5275e0d1610272958121af87787bb` 作为当前 POC 固定基线。DSH 处于 Developer Preview；API 破坏性变化按显式升级处理。

## 验收条件
- AC-001-01：通过 DSH Web 的 Plugins → Add plugin 在指定 Profile 加载外部 Bundle，安装、启用和卸载可复现。
- AC-001-02：Host half 与 Client half 分别加载，dispose 后无残留 Slot/handler。
- AC-001-03：Studio 导航项可打开同 id 的主面板；移除插件后两个注册均释放，Harness 核心源码无需改动。
- AC-001-04：固定 DSH 版本上完成真实 Web UI 浏览器验收，记录 DSH/Plugin SHA、环境和结果。
- AC-001-05：DSH 版本不匹配时明确报错/拒绝启动，不静默兼容未知 API。

## POC 证据（局部通过，不代表 SR 完成）

- PR [#4](https://github.com/odango-chan/dsh-skill-studio/pull/4) 已合入 Host / Client / Bundle，并通过独立消费者离线安装及插件面板 smoke。
- PR [#5](https://github.com/odango-chan/dsh-skill-studio/pull/5) 的 native DSH Profile smoke 通过 Plugins → Add plugin 安装外部 Bundle，验证 SKILL Studio 面板和 CA 模式 Agent Preset，并卸载后验证 Client 入口消失及 Host dispose。
- 最终 PR Head 89fb9b7fd882c9dad477232d7955e039896794f7 的 workflow [#47063200785](https://github.com/odango-chan/dsh-skill-studio/actions/runs/47063200785) SUCCESS。
- 当前固定 DSH 为 0.2.2-rc.5 / 9c2670d3bce5275e0d1610272958121af87787bb。本证据不证明所有未来 DSH 版本兼容。
- AC-001-01～04 已有 POC 范围证据，但完整 SR 验收仍需按本 SR 重新核对；AC-001-05 版本不匹配拒绝启动尚未验证。

## 证据
设计 Issue：#1；实现 PR：#4、#5；POC 局部 PASS；SR 状态仍 DRAFT，完整 AC 未验收。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立初始需求与 AC | 新仓初始化 | IR-001；Issue #1 |
| 2026-12-02 | 0.1.1 | Codex | 范围、AC | 明确三包结构与同 id 面板注册 | 验证真实 DSH Web 接入 | PR #2；P1-03 |
| 2026-12-02 | 0.1.2 | Codex | 范围、AC | 移除旧提案接口，登记原生 Bundle 安装入口 | 增量复评 | PR #2 |
| 2026-12-03 | 0.1.3 | GPT-6.2 | 依赖、POC 证据 | 固定实际 POC DSH 版本并回填 PR #4/#5 native Profile 验收 | 纠正过期基线并区分局部 POC 与 SR 验收 | PR #4、#5；Run #47063200785 |
| 2026-12-03 | 0.1.4 | Codex | 功能设计追踪 | 按一级功能回链对应设计 | 与功能树编号及名称一致 | PR #7 |
