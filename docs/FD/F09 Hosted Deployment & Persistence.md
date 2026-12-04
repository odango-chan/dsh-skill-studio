# F09 Hosted Deployment & Persistence

> 版本：0.1.2 · 状态：DRAFT · 日期：2026-12-04

关联需求见 [SR-007](../SR/SR-007-%E5%9C%A8%E7%BA%BF%E9%83%A8%E7%BD%B2%E4%B8%8EWorkspace%E6%8C%81%E4%B9%85%E5%8C%96.md)。

当前证据：已部署静态 Pages 预览。Hosted DSH Web、持久化恢复和回滚为 NOT_RUN。

## F09.01 Hosted DSH Web

在受控主机运行 DSH Web 和 Studio Bundle，记录 DSH 与插件版本，通过真实浏览器打开 Studio。

## F09.02 HTTPS / Access / Credential boundary

HTTPS 代理保留 Host 与 WebSocket 升级，验证访问身份。凭据只在服务端，错误 Host、直接监听端口及无授权访问应被拒绝或不可达。

## F09.03 DSH_HOME / Workspace 持久化

挂载 DSH_HOME 与 Workspace 的持久化目录，重启后逐项核对 Profile、Skill 文件和项目内容。

## F09.04 备份、恢复、升级和回滚

升级前保存可恢复的版本与卷备份，在受控环境演练回退。记录源版本、目标版本、恢复结果和文件完整性。

## 在线访问反馈

用户通过受控 DSH Web 进入同一 Studio 工作区。认证过期时显示重新登录入口，恢复后先核对原 Workspace 和文件版本再继续编辑。静态 Pages 样例标示「只读预览」；运行与保存入口仅在对应 Host 能力可用时开放。备份与回滚由部署环境管理。

## 服务端部署接线

反向代理终止 HTTPS，保留可信 Host 和 WebSocket 升级，DSH Web 监听受控后端。Workspace 路径和 DSH_HOME 分别映射到持久卷，Provider 凭据只由 Host 读取。部署验收从新浏览器会话完成登录、打开 Skill、保存和重启后重读；恢复演练用备份创建隔离实例并核对文件内容与 Profile 绑定。静态预览缺 Host 写入通道，按只读能力显示。

## 修订记录

2026-12-03 · 0.1.0 · 依据功能树和关联 SR 整理本功能的子项、行为与验收范围。

2026-12-04 · 0.1.1 · 补充本功能的界面入口、状态反馈与交互。

2026-12-04 · 0.1.2 · 补充实现边界、数据流与验证路径。
