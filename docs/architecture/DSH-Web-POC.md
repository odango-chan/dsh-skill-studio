# 首个 DSH Web POC

> 版本：0.1.0 · 状态：DRAFT · 日期：2026-12-02
>
> 关联 SR-001、SR-002、SR-005、SR-007。当前为设计阶段验证方案，浏览器与运行验收均为 NOT_RUN。

目标是在固定 DSH `841f76d3c51966375ebed9b25512ebce4ac02079` 上验证插件装载、共享文件身份，以及 Agent 提案与用户确认写入的最短路径。先用受控本地 Web Profile 和持久化测试目录，再到受控 Hosted DSH Web 环境验证 HTTPS 与重启恢复。

| 顺序 | 验证 | 通过条件 |
|---|---|---|
| 1 | 安装外部 Bundle 并启动 Web Profile | Host、Client 装载成功；侧栏入口打开同 id 主面板；卸载后入口、面板与 Host handler 释放。 |
| 2 | 在绑定 Workspace 打开一个最小 Python Skill | Editor 与 Studio Agent 读取同一实体文件；编辑保存、重开与重启后内容一致。有效 `SKILL.md` 可被 DSH 发现，Session root/cwd 不一致时拒绝绑定。 |
| 3 | Agent 提交一笔两文件提案 | 浏览器显示两个 Diff；提案前后文件版本相同。证明受控 Profile 的有效工具集合只含根内只读和提案能力。 |
| 4 | 用户确认 Apply，随后 Undo | 重读两个文件验证 Apply/Undo 的内容，重复同一提交只完成一次。修改其中一个目标后 Apply 应整体拒绝；模拟提交中断须验证回滚或明确的恢复状态。 |
| 5 | 托管环境冒烟 | 独立域名 HTTPS、WebSocket 与私下配对可用，直接访问后端端口不可达。重启后重新打开同一 Workspace，文件与历史仍可读。 |

若第 1 步失败，记录是外部 Bundle 安装、Client module 加载、服务注入或 Slot 注册失败。第 2 步失败时记录 Workspace ID、已脱敏的根目录身份与实际 Session 绑定结果。第 3 或 4 步需先证明工具限制和底层写入前提，缺少前提时只验证只读提案。验收记录包含固定 DSH/Studio SHA、运行命令、浏览器版本、逐项结果及脱敏证据。

阶段验证用最小源码样例。Python LSP、pytest 和真实 Runtime 由相应 SR 验收。Execution Explorer 的真实数据接入依赖 SR-004 的 Runtime 记录。

## 修订记录

| 日期 | 版本 | 修订者 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | Codex | 全文 | 定义首个 POC 的五步验证 | 尽早核验 Hosted DSH Web 的集成点 | Issue #1；PR #2 |
