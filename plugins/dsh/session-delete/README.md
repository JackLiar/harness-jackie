# @jackie/dsh-session-delete

[English](README.en.md)

在侧栏永久删除一个 DSH 会话：归档按钮之后多一个垃圾桶按钮，右键菜单里也有同一项；点击后二次确认，确认即删除该会话的日志目录。

## 入口

- **行悬停**：侧栏会话行悬停时的按钮组里，垃圾桶排在归档按钮之后（归档 order 100，删除 order 110）。
- **右键菜单**：会话菜单里“删除会话”排在“归档会话”之后，红色危险项。
- 当前正在查看的会话**不会**显示删除入口；直接请求接口也会被拒绝。

## 行为

- **冷会话**（没有驻留 Agent）：停止/归档 → 删除 `~/.dsh/sessions/<cwd>/<sessionId>/` 整个目录 → 取消归档 → 从列表移除。立即生效，不可恢复。
- **仍有 Agent 的会话（含运行中）**：先停止并归档，行立即从侧栏消失，目录内写入 `.dsh-delete-pending`；**下次 DSH 启动**时由插件删除目录。重启之前如果去“全部对话（显示已归档）”里取消归档，就视为撤销这次删除，重启时会保留日志并清除标记。
- 当前会话永远不进入上面两条路径。
- 删除的是**会话日志目录**；附件、工作区文件、Git 工作树、子代理会话日志不会被一起删除（工作树由归档流程清理）。
- 会话搜索索引会在下一次搜索时自动对齐；列表来自磁盘扫描，删除后刷新/重启都不会再出现。

## 安装

```sh
dsh plugin --profile web add /绝对路径/plugins/dsh/session-delete
```

或固定 commit 的 Git 子目录：

```sh
dsh plugin --profile web add 'git+https://github.com/<you>/<repo>.git#<40位commit>&path:/plugins/dsh/session-delete'
```

安装后在 Plugins 页启用并**刷新页面**（Client bundle 需要重新加载）。

## 安全

- 客户端只在同源已认证页面内调用 `POST /__jackie/session-delete`；Host 用 `ctx.connection.admit(req)` 校验来源与登录态。
- Host 只删除持久化层返回的、目录名与会话 id 完全一致的会话目录，并拒绝根目录/相对路径/不匹配目录。
- 删除操作不可撤销；想“只是从列表隐藏”请继续使用归档。

## 兼容性

- **DSH 0.3.0+**：WebServer 在分发前完成认证，并把 `peer` 作为 handler 的第三个参数传入；插件使用该 `peer`，不再对 `IncomingMessage` 调用 `connection.admit()`。
- **DSH 0.2.x**：旧 carrier 不传 `peer`，插件回退到原来的 `connection.admit(req)` 校验。
- **0.3.0 的裸 UUID 会话**：子代理会话使用裸 UUID（不是 `session-` 前缀）；删除接口和目录校验同时接受 `session-<suffix>` 与裸 UUID，目录名仍必须与会话 id 完全一致。
- 升级到 0.3.0 后如果删除请求返回 **400 空响应**，就是这个认证参数差异；当前代码已兼容。

## 限制

- 运行中会话的日志清理是延迟的（下次 DSH 启动），因为 DSH 没有从插件调用 Agent disposer 的公开入口；立即删除可能被仍驻留的 Agent 写回。
- 只会删除单个会话；子代理会话、附件、备份不在范围内。
- 禁用/卸载插件后，已写标记的延迟清理不会执行；重新启用后下次启动会继续。
- 依赖 Host 的 Node 文件系统访问；仅 Web profile 有意义。

## 测试

```sh
node --test test/session-path.test.mjs
```
