# SR-007：在线部署与 Workspace 持久化

> 版本：0.1.3 · 状态：DRAFT · 创建日期：2026-12-02  
> 上游 IR：IR-006 · 设计依据：在线部署与持久化设计；ADR-0003  
> 目标仓：odango-chan/dsh-skill-studio

功能设计见[F09 Hosted Deployment & Persistence](../FD/F09%20Hosted%20Deployment%20%26%20Persistence.md)。

## 目标
提供可从浏览器访问的完整在线 Studio，包含 DSH Agent、编辑器和受控 Workspace；重启和升级后保留用户数据。

## 范围
- 在受控服务器/容器运行 DSH Web 与 Studio Plugin。
- 通过 HTTPS reverse proxy 暴露 Web UI，校验 loopback listener、public URL、trusted host、WebSocket 与启动凭据交换。
- 持久化 DSH_HOME、Profile、Plugin 配置、Workspace 和 Skill 文件。
- 模型/Provider 凭据仅存储在服务端。
- 提供备份、升级、回滚和部署验收。
- GitHub Pages 可用于文档或静态只读展示，但不作为完整 Agent Studio Runtime。

## 非目标
首期不做公共匿名访问或多租户；不把 GitHub Pages 当作 DSH Host；不承诺浏览器 OPFS 等同于服务器备份；不在没有隔离和访问控制的共享主机执行不可信 Python Skill。

## 验收条件
- AC-007-01：用户通过 HTTPS 访问在线 DSH Web，并加载 Studio Plugin。
- AC-007-02：浏览器不包含 Provider Key/Host Secret；凭据仅在服务端。
- AC-007-03：服务重启后 DSH Profile、Workspace 和 Skill 文件完整恢复。
- AC-007-04：部署升级失败可回滚到上一个可运行版本，且不丢失 Workspace。
- AC-007-05：非授权访问被拒绝；首期服务仅允许明确配置的可信用户。
- AC-007-06：真实浏览器验收记录服务版本、插件版本、部署 SHA、持久化卷和恢复结果。

- AC-007-07：代理保留浏览器 Host 和 WebSocket 升级，可信域名经 HTTPS 完成 launch token / session cookie 交换；无凭据、错误 Host、直接访问监听端口均被拒绝或不可达；共享日志和证据不包含启动凭据。

## 依赖
DSH Web reverse proxy deployment API；目标服务器/容器平台、域名、TLS 和持久化存储；DSH Plugin package 安装/升级机制。

## 当前部署证据（仅静态预览）

- main f39f2b749abb28eeb6fb70ff905efec720f8e1ca 的手动 workflow [#47064108788](https://github.com/odango-chan/dsh-skill-studio/actions/runs/47064108788) 中 Preview、Pages Artifact、Deploy 三个 Job 均 SUCCESS。
- Pages 部署的是 DSH Web Worker 静态预览，使用 keyless mock profile；不承载持久化 Hosted DSH Host、服务端 Agent、生产凭据或 Python Runtime。
- Hosted DSH Web 尚未配置目标服务器、反向代理、持久化卷、服务端凭据和备份/恢复；AC-007-01～07 仍 NOT_RUN。

## 证据
设计 Issue：#1；静态 Pages 预览部署 PASS（非 SR-007 AC）；Hosted DSH Web / Workspace 持久化未部署，SR 状态仍 DRAFT。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 建立 Hosted DSH Web 在线部署需求 | 用户明确要求保留在线版 | IR-006；Issue #1 |
| 2026-12-02 | 0.1.1 | Codex | 范围、AC | 补齐 Web 启动与访问边界验收 | 验证固定版代理契约 | PR #2；P2-06 |
| 2026-12-03 | 0.1.2 | GPT-6.2 | 当前部署证据 | 登记 Pages 静态 Worker 预览已部署，并明确 Hosted DSH Web 未部署 | 防止将静态预览夸大为完整在线产品 | Run #47064108788 |
| 2026-12-03 | 0.1.3 | Codex | 功能设计追踪 | 按一级功能回链对应设计 | 与功能树编号及名称一致 | PR #7 |
