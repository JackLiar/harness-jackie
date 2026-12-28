# @jackie/dsh-colibri-theme

[English](README.en.md)

把 **[colibri.vim](https://github.com/archseer/colibri.vim)**（Helix 编辑器的默认主题）的配色做成 DSH Web 主题。启用该 bundle 后，界面会叠加 colibri 的紫/薰衣草色系；设置里的浅色/深色/跟随系统仍然有效，并分别使用 colibri 的浅色与深色变体。

要求 DSH 0.4.0-rc.1 及以上 0.4.x（包清单的 `engines.dsh`）。

## 工作原理

DSH 的主题层允许插件通过 `ctx.theme.overrideTokens(source, tokens)` 叠加一层 CSS 变量覆盖；每个 token 同时提供 `light`/`dark` 两个值，所以：

- 选择浅色 → colibri 的浅色变体；
- 选择深色或系统深色 → colibri 的深色变体（Helix 默认观感）；
- 主题层随插件卸载自动移除，恢复 DSH 默认配色；
- 不需要、也不会出现在 Settings 的 Appearance 选项里——DSH 的第三方主题就是这种覆盖层，插件本身就是开关。

## 覆盖范围

- 表面与层级：`bg-base`、`layer-1/2/3`、overlay、sidebar、输入区、菜单、卡片、代码块、toast/tooltip、hovercard、插图色。
- 文本：primary/secondary/tertiary/caption/link/brand/menu 等。
- 边框：`l1–l4`、selected、inverted。
- 交互与强调：brand、primary/info 按钮、ghost/floating、hover/active 填充、滚动条、开关滑块、轨迹强调色。
- 状态与图表：success/error/warn/idle/done/business、图表三色。
- 代码相关：diff 颜色、JSON 树、Shiki 语法 token（constant/string/comment/keyword/parameter/function/punctuation/link）。

没有覆盖全部 token：例如遮罩、部分工具栏/品牌插画、极少数组件私有颜色仍用 DSH 默认值；字体与字号不受影响。

## 启用与停用

安装后在 **Plugins** 页启用即生效（默认会在新页面加载时应用）。停用/卸载后立刻恢复默认主题。

```sh
dsh plugin --profile web add /绝对路径/plugins/dsh/colibri-theme
```

或固定 commit 的 Git 子目录：

```sh
dsh plugin --profile web add 'git+https://github.com/<you>/<repo>.git#<40位commit>&path:/plugins/dsh/colibri-theme'
```

也可用 Web 的 **Plugins → Add plugin**。停用：Plugins 页开关；卸载：`dsh plugin --profile web remove @jackie/dsh-colibri-theme`。

## 备注

- 颜色取自 colibri.vim 的 dark/light 两个分支；深色是 Helix 默认风格，浅色是对应翻译，个别状态色为可读性做了微调。
- 修改 `client.js` 后刷新页面生效（它是普通浏览器 bundle，HMR 可能不重建）。
- 配色不改变布局、字体、图标形状；只覆盖颜色 token。
