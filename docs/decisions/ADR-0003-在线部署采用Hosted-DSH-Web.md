# ADR-0003：完整在线版部署为 Hosted DSH Web

> 状态：PROPOSED · 日期：2026-12-02  
> 关联：IR-006；SR-007

## 背景
DSH Plugin 的 Host half、Agent、Workspace 和 Python 工具链不能由纯静态 GitHub Pages 承载。用户明确要求新 Studio 保留在线版。

## 决策
- 完整在线产品运行在受控服务器上的 DSH Web，并安装 Studio Plugin。
- 通过 HTTPS reverse proxy 暴露；配置 DSH public URL / trusted host。
- DSH_HOME、Profile、Workspace 和 Skill 文件存储在持久化卷。
- GitHub Pages 只作为文档、Landing Page 或静态只读预览。
- 首期部署限定单用户/可信用户；不开放匿名多租户和不可信 Python 执行。

## 后果
- 需要目标服务器、域名/TLS、持久化存储和服务端凭据管理。
- 部署验收必须包含重启恢复、版本升级/回滚和真实浏览器测试。
- Pages 部署不能替代 DSH Web 服务部署。

## 修订记录
| 日期 | 版本 | 修订者/模型 | 章节 | 修改 | 原因 | 关联 |
|---|---|---|---|---|---|---|
| 2026-12-02 | 0.1.0 | GPT-6.2（ChatGPT） | 全文 | 提出 Hosted DSH Web 在线部署决策 | 保留完整在线 Agent Studio | Issue #1 |
