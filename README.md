# agent-plugins

个人使用的 AI coding harness 插件仓库。每个 harness 一个目录，子目录是彼此独立的包，不同 harness 之间不共享。

```
plugins/
├── dsh/            # DeepSeek Harness (dsh) 的 bundle
│   ├── command-policy/
│   ├── gnome-notifier/
│   ├── windows-notifier/  # Windows toast 通知（Windows 与 WSL Host 都可投递到 Windows）
│   ├── colibri-theme/   # colibri.vim（Helix 默认）配色的 Web 主题
│   └── session-delete/  # 侧栏永久删除会话
└── opencode/       # opencode 插件（dsh 不会加载）

extensions/
└── gnome/
    └── dsh-focus@jackie/   # 可选：GNOME Shell 42–48 扩展，点击通知时聚焦已有 Edge 窗口/工作区
```

## DeepSeek Harness 插件

当前插件要求 DSH 0.4.0-rc.1 及以上 0.4.x（各包 `engines.dsh` 为 `^0.4.0-rc.1`），
不再兼容 DSH 0.2/0.3。

`plugins/dsh/` 下的每个目录都是独立的 bundle 包：声明 `dsh.bundle.patch`（插入插件 row 的 Loader 补丁），需要浏览器界面时再声明 `dsh.client`；不含构建步骤，也没有运行时依赖。会 import dsh 随包发行的 Host 插件要把它们写进 `peerDependencies`：

- 从 registry 或 Git 安装时，包落在 profile 自己的包作用域里，dsh 安装目录会自动提供这些包。
- 用本地 `link:`/`file:` 安装时，包从本仓库解析；DeepSeek Harness 会按声明的 `peerDependencies` 把插件的裸 import 路由到安装目录里的副本。声明它们（并标成 optional，因为安装目录已经自带）能让两种安装方式都可用。

开发时链接一个 bundle（Host 会链接这份 checkout）：

```sh
dsh plugin --profile web add "$PWD/plugins/dsh/command-policy"
```

或在 Web 界面用 **Plugins → Add plugin** 填写绝对路径。安装固定 commit 的 Git 子目录版本：

```sh
dsh plugin --profile web add 'git+https://github.com/<you>/<repo>.git#<40位commit>&path:/plugins/dsh/command-policy'
```

`path:` 指向的目录必须自己就是包根（有自己的 `package.json`）。只有「完整 40 位 commit + 单个 path」才能从 Plugins 页更新。插件配置存放在 profile 的 `cordis.patch.yml`，不在包里，因此重装不会丢失。

## GNOME Shell 扩展（可选）

`extensions/gnome/dsh-focus@jackie/` 是 `gnome-notifier` 的可选配套扩展：点通知时聚焦已有的 Edge 窗口并切到它所在工作区，不再新开标签页。支持 GNOME Shell 42–48，安装脚本会按 `gnome-shell --version` 自动选择 42–44 的 legacy 变体或 45–48 的 ES module 变体。

```sh
bash extensions/gnome/dsh-focus@jackie/install.sh
```

安装后需要**注销并重新登录一次**（GNOME Shell 只在启动时扫描扩展目录）。登录前通知点击仍走 `xdg-open` 回退。详见扩展目录的 `README.md`。
