# 首个 DSH Web POC

> 版本：0.1.2 · 状态：DRAFT · 日期：2026-12-02
>
> 关联 SR-001、SR-002、SR-005、SR-007。当前为设计阶段验证方案，浏览器与运行验收均为 NOT_RUN。

目标是在固定 DSH `841f76d3c51966375ebed9b25512ebce4ac02079` 上验证插件装载、共享文件身份，以及通过 DSH 原生会话修改 Skill 的最短路径。先用受控本地 Web Profile 和持久化测试目录，再到受控 Hosted DSH Web 环境验证 HTTPS 与重启恢复。

| 顺序 | 验证 | 通过条件 |
|---|---|---|
| 1 | 在 Web Profile 通过 Plugins → Add plugin 加载本地构建的 Bundle | Host、Client 装载成功；侧栏入口打开同 id 主面板；卸载后入口、面板与 Host handler 释放。 |
| 2 | 在绑定 Workspace 打开一个最小 Python Skill | Editor 与 Studio Agent 读取同一实体文件；编辑保存、重开与重启后内容一致。有效 `SKILL.md` 可被 DSH 发现，Session root/cwd 不一致时拒绝绑定。 |
| 3 | 通过原生 Agent 会话修改同一个 Skill | 使用 DSH 原生文件工具，记录审批、实际工具结果与原生改动反馈。拒绝审批、写入 Workspace 和平台临时目录之外的路径，或读取版本过期时，目标文件不变。 |
| 4 | 验证 Agent 修改与编辑器的同步 | 无本地修改时，编辑器刷新磁盘内容；缓冲区已有未保存内容时保留编辑并提示冲突。 |
| 5 | 托管环境冒烟 | 独立域名 HTTPS、WebSocket 与私下配对可用，直接访问后端端口不可达。重启后重新打开同一 Workspace，文件与历史仍可读。 |

固定版 DSH 的 [Host 插件入门](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/docs/user/develop/basic/index.md) 提供 `pnpm dsh web --patch ./scratch-plugin/cordis.yml`，可独立验证 Host 生命周期。第 1 步仍需使用 [DSH 原生插件管理入口](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-plugin-manager/README.md) 验证完整 Bundle 和 Client 主面板。

若第 1 步失败，记录是外部 Bundle 安装、Client module 加载、服务注入或 Slot 注册失败。第 2 步失败时记录 Workspace ID、已脱敏的根目录身份与实际 Session 绑定结果。第 3 或 4 步失败时，记录 DSH 权限策略、工具实际结果及缓冲区状态。验收记录包含固定 DSH/Studio SHA、运行命令、浏览器版本、逐项结果及脱敏证据。

阶段验证用最小源码样例。Python LSP、pytest 和真实 Runtime 由相应 SR 验收。Execution Explorer 只读，其真实数据接入依赖 SR-004 的 Runtime 记录。

## 修订记录

| 日期 | 版本 | 修订者 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | Codex | 全文 | 定义首个 POC 的五步验证 | 尽早核验 Hosted DSH Web 的集成点 | Issue #1；PR #2 |
| 2026-12-02 | 0.1.1 | Codex | 验证步骤 | 改为原生 Agent 修改与编辑器同步 | 复用 DSH 原生修改与审阅，源码为唯一编辑入口 | PR #2 |
| 2026-12-02 | 0.1.2 | Codex | 验证步骤 | 补充原生安装入口、Host 冒烟和权限验证 | 区分 Host 可加载与完整 Bundle 浏览器验证 | PR #2 |
