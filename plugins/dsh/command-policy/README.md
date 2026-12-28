# @jackie/dsh-command-policy

[English](README.en.md)

命中规则的 shell 命令在执行前请你批准。默认对 `git commit`、`git push`、
`git merge`、`git rebase` 询问。规则可在 **Plugins** 页该插件的行页面里增删改并逐条启用/停用，
也可以在项目根目录的 `.dsh/command-policy.json` 中追加项目级规则。

要求 DSH 0.4.0-rc.1 及以上 0.4.x（包清单的 `engines.dsh`）。

## 使用

1. 安装并启用该 bundle（见下文）。
2. 打开 **Plugins → 已安装 → 命令策略 → 包含的组件**，点击 **命令策略** 行进入配置页。
3. 添加、编辑、删除规则，用每行前面的开关启用/停用规则，选择「未匹配命令」的默认动作，点 **保存**。下一次工具调用即生效，无需重启。

每条规则由 `pattern`、`action` 与启用开关（配置里的 `enabled`，默认 `true`）组成；`拒绝` 规则还可以填一个可选的 `reason`（见下文「拒绝理由」）：

| 动作 | 行为 |
|---|---|
| `询问` | 命令执行前弹出审批，你允许后才运行。 |
| `允许` | 直接运行，不询问。 |
| `拒绝` | 命令不会运行，模型收到错误。 |

规则按顺序匹配，**最后命中的规则生效**，因此可以把更精确的规则追加在后面来覆盖宽泛规则。随包默认是四条 `询问` 规则（上面的 git 命令）；未匹配命令默认 `允许`。

- 关闭的规则仍保存在配置里（`enabled: false`），只是不参与匹配；重新打开后立即恢复，不需要重新填写。
- 关闭的规则允许暂时没有模式；重新打开并保存前需要填写非空 `pattern`。

### 拒绝理由

动作是「拒绝」的规则可以在配置页的规则下方多填一行可选的**拒绝理由**（多行输入框）。命令命中后被自动拒绝、不会执行；这条理由会被放进模型收到的工具失败内容里，并告诉模型按这个理由换一种做法继续，不要重复这条命令或试图绕过规则，只有在没有别的办法时才来找你。配置页的说明会跟着理由一起提示这一点。没填理由的规则保持原来的文案（不要重试，请用户执行或说明原因）。

- 理由只在 `action` 为 `deny` 时生效；写给 `ask` / `allow` 规则的理由不会使用，并且保存时会被丢弃。未匹配命令的 `defaultAction` 不是规则，没有理由字段。
- 首尾空白会被去掉；最多保留 500 个字符，超出的部分会被截断（配置页的输入框也限制为 500）。
- 理由可以多行，会进入模型对话，不要写不想让模型看到的内容。
- `ask` 规则在子代理或 `never` 审批策略下被自动拒绝时，模型看到的是 DSH 自己的通用拒绝文本，本插件不会把规则里的理由带过去。

## 匹配方式

规则按命令**开头的词**逐个 shell 词匹配；`*` 匹配一个词内的任意字符，`?` 匹配一个字符。规则里的引号和反斜杠会被忽略（分析后的命令已去引号）：粘贴 `git commit -m "message"` 也能命中 `git commit -m message`。所以 `git commit` 命中 `git commit -m "msg"`，但不命中 `git commit-tree`；`git push` 也能命中 `git -C ../repo push`（会跳过 git 全局选项）。

分析器会把 `&&`、`||`、`;`、`|`、`&`、换行、子 shell 括号拆成多条命令，去掉开头的 `VAR=value` 赋值与 `sudo`、`env`、`xargs`、`timeout`、`nohup`、`nice`、`time`、`command`、`exec` 等包装器，并对 `bash -c '…'`、`$(…)`、反引号、`env -S '…'`、`eval` 再向下分析，最多三层。只检查 `bash` 与 `pwsh` 工具（含两者的持久化变体）。

## 项目级策略

除 profile 里的全局规则外，项目还可以在项目根目录放一个 `.dsh/command-policy.json`，为该项目追加规则：

```json
{
  "rules": [
    { "pattern": "npm publish", "action": "deny", "reason": "发布由用户自己手动执行；改完只提交代码即可。" },
    { "pattern": "git push --force", "action": "deny", "enabled": true }
  ],
  "defaultAction": "ask"
}
```

- 项目根按 DSH 的约定确定：从命令的生效工作目录（会话当前目录，或 `bash`/`pwsh` 的 `workdir` 参数）向上找最近的、含 `.git` 的目录；找不到时就是该工作目录本身。配置文件放在该项目的 `.dsh/` 目录里。
- 生效规则 = 启用的全局规则（按顺序）+ 启用的项目规则（按文件顺序），**最后命中的规则生效**。项目规则因此可以新增规则、收紧规则，也可以写 `allow` 覆盖全局的 `ask`/`deny`。项目文件里的 `defaultAction` 覆盖全局默认动作；省略则继承全局。
- 项目规则与全局规则同形，同样支持 `enabled`（省略视为启用）和 `reason`（拒绝理由，规则命中时与全局规则用法相同）。`rules` 省略表示只覆盖 `defaultAction`；未知字段忽略。
- 每次工具调用都会读取项目文件；解析结果按文件 mtime/size 缓存，文件修改后下一次调用生效，删除文件即恢复只用全局规则，无需重启。
- 文件缺失、不是合法 JSON 对象、超过 256 KiB 或读取失败时，该项目策略被忽略（同一文件版本只警告一次），仍然使用全局规则，不影响命令执行。无效的规则条目逐条跳过并警告。
- 只对本地执行的工具调用生效：没有 Agent 会话，或工具在远程执行 host 上运行时，只使用全局规则。
- 项目文件随仓库分发，可以放宽全局策略；只在你信任的仓库里使用。

## 限制

- 这是字符串层策略，不是内核边界：脚本内的命令、别名、`find -exec`、PTC `run_code` 的子进程、MCP 工具、终端工具都可能绕过。硬边界仍是 sandbox 模式。
- 子代理会话固定 `approval: never`，因此 `询问` 规则在子代理中会**直接拒绝**，不会弹审批；preset 使用 `never` 的会话同理。这条路径由 DSH 生成拒绝文本，规则里的 `reason` 不会传给模型。
- 无人值守运行（headless、无人应答的定时任务）按 fail-closed 处理。
- 全局规则对当前 profile 生效，覆盖所有会话与子代理；项目规则只在对应项目的本地命令上追加。
- 项目策略按命令的起始目录判定：在命令字符串里先用 `cd` 进入别的仓库或子目录，不会切换使用的项目配置。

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

## 测试

```sh
node --test plugins/dsh/command-policy/test/*.mjs
```

## 配置存放

全局规则是本插件 `Config` 的 volatile 字段：配置页通过 Settings 服务把改动写进 profile 的 `cordis.patch.yml`，运行中的插件原地更新，因此重装或升级插件不会丢失规则。项目规则存放在各自项目的 `.dsh/command-policy.json`，不写入 profile。
