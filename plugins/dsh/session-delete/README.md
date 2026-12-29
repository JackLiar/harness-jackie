# @jackie/dsh-session-delete

[English](README.en.md)

在侧栏永久删除一个 DSH 会话：归档按钮之后保留垃圾桶按钮，右键菜单里也有同一项；二次确认后调用 DSH 官方的 `workspaceRegistry.deleteSession()`。DSH 0.4 提供删除 API，但没有内置的会话删除按钮，这个插件补的是界面入口；同时补上 DSH 0.4.0-rc.1 的会话控制器不释放空闲 Agent 写句柄的兼容释放。

## 入口

- **行悬停**：侧栏会话行悬停时的按钮组里，垃圾桶排在归档按钮之后（归档 order 100，删除 order 110）。
- **右键菜单**：会话菜单里“删除会话”排在“归档会话”之后，红色危险项。
- 当前正在查看的会话**不会**显示删除入口；直接请求接口也会被拒绝。

## 行为

- 删除通过 DSH 的 `workspaceRegistry.deleteSession()` 完成：先停止并释放运行中的会话/Agent，再删除持久化日志和 Workspace 注册表中的记录；根会话的子代理和侧边对话也会按官方语义一并删除。
- 插件加载之后打开或创建的会话不需要重启或延迟清理，确认后立即进入官方删除流程；插件会先释放本次运行中记录的、属于该删除集合的 Agent 写句柄（见下面的“兼容释放”）。
- 当前正在查看的会话永远不删除；如果待删会话的删除集会包含当前会话（例如当前正在查看它的子代理），入口会隐藏，Host 也会拒绝。
- 写句柄释放之后仍被占用（例如另一个 DSH 进程持有，或 Agent 在插件加载前就已经存在）、存储后端不支持永久删除、停止超时时，删除会被拒绝并返回错误，不会显示成功。
- 旧版本插件留下的 `.dsh-delete-pending` 标记会在插件启动时迁移：仍处于归档状态的会话调用官方删除；已取消归档的会话只删除标记。
- 附件、工作区文件和 Git 工作树不会随会话删除；子代理和侧边对话日志会随根会话一起删除。
- 删除不可恢复；只想从列表隐藏请使用归档。

## 安装

```sh
dsh plugin --profile web add /绝对路径/plugins/dsh/session-delete
```

或固定 commit 的 Git 子目录：

```sh
dsh plugin --profile web add 'git+https://github.com/<you>/<repo>.git#<40位commit>&path:/plugins/dsh/session-delete'
```

安装后在 Plugins 页启用并**刷新页面**（Client bundle 需要重新加载）。插件启用或更新后，建议**重启一次 DSH**：重启前已经打开的 Agent 句柄不会被新加载的插件记录；重启后新建或重新恢复的 Agent 才会纳入兼容释放。

## 安全

- 客户端只在同源已认证页面内调用 `POST /__jackie/session-delete`；WebServer 在分发前完成 `auth: 'required'` 认证，Host 不再提供旧版的 `connection.admit(req)` 回退。
- Host 把会话 id 交给 DSH 官方删除入口；为了兼容释放，插件还会包装 Agent 创建方法，并在本插件发起的删除触发 `workspace/session-stop` 时释放所记录的句柄。插件不直接拼接、重命名或删除会话目录；会话是否存在、来源是否允许、存储后端是否支持、写锁是否释放仍由 DSH 校验。
- 删除操作不可撤销；想“只是从列表隐藏”请继续使用归档。

## 兼容释放（DSH 0.4.0-rc.1）

DSH 0.4.0-rc.1 的会话控制器在恢复会话后把 `AgentHandle` 丢弃了，空闲 Agent 会一直持有会话写锁直到 DSH 退出；而官方删除在取写锁前派发的 `workspace/session-stop` 只取消运行中的回合。结果是：当前 DSH 这次运行期间打开过、但此时没有在跑的会话，用官方 API 删除时会报 `SessionAlreadyOwnedError`。

插件在 `agents` 服务的 `create`、`resume`、`createFromData` 上包装了一层，记录返回的句柄。只有**本插件发起的删除**触发 `workspace/session-stop` 时，插件才释放该删除集合中仍然存活的已记录 Agent，然后由 DSH 继续取写锁并删除历史。归档或其他流程的停止不受影响。

这是对 DSH 0.4 内部 `AgentRegistry` 形状的兼容补丁（方法需要挂在服务原型上）；DSH 升级后如果这一形状改变，插件会记录警告并退回“重启后再删除”。它只释放**本进程**里已知的句柄；另一个 DSH 进程持有的写锁仍只能等那个进程退出后解除。

## 兼容性

- 要求 DSH 0.4.0-rc.1 及以上 0.4.x（包清单的 `engines.dsh`）。
- 使用 0.4 的 `workspaceRegistry.deleteSession()`；不再兼容 DSH 0.2/0.3。
- 旧版本留下的 `.dsh-delete-pending` 标记只做一次性清理，新删除不再写标记。
- 兼容释放依赖 `AgentRegistry` 的服务原型方法；如果 DSH 0.4.x 后续版本修复了控制器自身并调整内部结构，需要重新确认这一层是否仍需要。

## 限制

- 当前会话以及会把当前会话一起删除的祖先会话不能删除。
- 单独删除仍有创建者的子代理会被 DSH 拒绝；它会随创建它的根会话一起删除。
- 插件加载前已经存在的 Agent 句柄不会被记录；需要重启 DSH 再删除。启用或更新插件后如果 DSH 一直运行，之前打开的会话仍可能被占用。
- 被其他进程持有会话写锁时删除会被拒绝；存储后端不支持删除（例如 SQLite 后端）时同样会拒绝。
- 禁用/卸载插件后，旧版本已写标记的清理不会执行；重新启用后启动时继续处理。
- 仅 Web profile 有意义。

## 测试

```sh
node --test test/*.mjs
```
