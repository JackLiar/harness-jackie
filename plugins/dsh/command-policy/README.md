# @jackie/dsh-command-policy

[English](README.en.md)

命中规则的 shell 命令在执行前请你批准。默认对 `git commit`、`git push`、
`git merge`、`git rebase` 询问，规则可在 **Plugins** 页该插件的行页面里增删改。

## 使用

1. 安装并启用该 bundle（见下文）。
2. 打开 **Plugins → 已安装 → 命令策略 → 包含的组件**，点击 **命令策略** 行进入配置页。
3. 添加、编辑、删除规则，选择「未匹配命令」的默认动作，点 **保存**。下一次工具调用即生效，无需重启。

每条规则由 `pattern` 与 `action` 组成：

| 动作 | 行为 |
|---|---|
| `询问` | 命令执行前弹出审批，你允许后才运行。 |
| `允许` | 直接运行，不询问。 |
| `拒绝` | 命令不会运行，模型收到错误。 |

规则按顺序匹配，**最后命中的规则生效**，因此可以把更精确的规则追加在后面来覆盖宽泛规则。随包默认是四条 `询问` 规则（上面的 git 命令）；未匹配命令默认 `允许`。

## 匹配方式

规则按命令**开头的词**逐个 shell 词匹配；`*` 匹配一个词内的任意字符，`?` 匹配一个字符。规则里的引号和反斜杠会被忽略（分析后的命令已去引号）：粘贴 `git commit -m "message"` 也能命中 `git commit -m message`。所以 `git commit` 命中 `git commit -m "msg"`，但不命中 `git commit-tree`；`git push` 也能命中 `git -C ../repo push`（会跳过 git 全局选项）。

分析器会把 `&&`、`||`、`;`、`|`、`&`、换行、子 shell 括号拆成多条命令，去掉开头的 `VAR=value` 赋值与 `sudo`、`env`、`xargs`、`timeout`、`nohup`、`nice`、`time`、`command`、`exec` 等包装器，并对 `bash -c '…'`、`$(…)`、反引号、`env -S '…'`、`eval` 再向下分析，最多三层。只检查 `bash` 与 `pwsh` 工具（含两者的持久化变体）。

## 限制

- 这是字符串层策略，不是内核边界：脚本内的命令、别名、`find -exec`、PTC `run_code` 的子进程、MCP 工具、终端工具都可能绕过。硬边界仍是 sandbox 模式。
- 子代理会话固定 `approval: never`，因此 `询问` 规则在子代理中会**直接拒绝**，不会弹审批；preset 使用 `never` 的会话同理。
- 无人值守运行（headless、无人应答的定时任务）按 fail-closed 处理。
- 规则对当前 profile 全局生效，覆盖所有会话与子代理。

## 安装

从本仓库 checkout 链接进 profile：

```sh
dsh plugin --profile web add /绝对路径/plugins/dsh/command-policy
```

从 Git 仓库安装时，固定完整 commit 并指定包子目录：

```sh
dsh plugin --profile web add 'git+https://github.com/<you>/<repo>.git#<40位commit>&path:/plugins/dsh/command-policy'
```

也可以在 Web 的 **Plugins → Add plugin** 里填写同样的 spec。停用走 **Plugins** 页的开关；卸载用同页的移除操作或 `dsh plugin --profile web remove @jackie/dsh-command-policy`。

## 配置存放

规则是本插件 `Config` 的 volatile 字段：配置页通过 Settings 服务把改动写进 profile 的 `cordis.patch.yml`，运行中的插件原地更新，因此重装或升级插件不会丢失规则。
