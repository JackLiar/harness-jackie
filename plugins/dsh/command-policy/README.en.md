# @jackie/dsh-command-policy

[中文](README.md)

Ask the user before matching shell commands run. Defaults cover `git commit`,
`git push`, `git merge`, and `git rebase`, and the rules are editable on this
plugin's row page under **Plugins**.

## Use

1. Install the bundle (see below) and enable it in **Plugins**.
2. Open **Plugins → Installed → Command policy → Components** and select the
   **Command policy** row to open its configuration page.
3. Add, edit, or delete rules, choose what unmatched commands do, and select
   **Save**. Changes apply on the next tool call; no restart is needed.

Each rule is a `pattern` plus an `action`:

| Action | Behavior |
|---|---|
| `ask` | The command asks for your approval before it runs. |
| `allow` | The command runs without asking. |
| `deny` | The command never runs; the model receives an error. |

Rules are matched in order and **the last matching rule wins**, so append a
narrower rule to override a broader one. The shipped defaults are four `ask`
rules (the git commands above); unmatched commands default to `allow`.

## Matching

Patterns match the **leading words** of a command, one shell word at a time;
`*` matches any characters inside one word and `?` one character. Quotes and
backslashes in a pattern are ignored, because the analyzed command is already
unquoted: pasting `git commit -m "message"` matches `git commit -m message`.
So `git commit` matches `git commit -m "msg"` but not `git commit-tree`, and
`git push` also matches `git -C ../repo push` (git global options are skipped).

The analyzer splits `&&`, `||`, `;`, `|`, `&`, newlines, and subshell
parentheses into separate commands, strips leading `VAR=value` assignments and
wrappers such as `sudo`, `env`, `xargs`, `timeout`, `nohup`, `nice`, `time`,
`command`, and resolves `bash -c '…'`, `$(…)`, `` `…` ``, `env -S '…'`, and
`eval` up to three levels deeper. Only the `bash` and `pwsh` tools (both the
one-shot and persistent variants) are inspected.

## Limitations

- This is a string policy, not a kernel boundary: commands inside scripts,
  aliases, `find -exec`, PTC `run_code` child processes, MCP tools, and terminal
  tools can bypass it. Keep the sandbox mode as the hard boundary.
- Delegated child agents pin the approval policy to `never`, so an `ask` rule
  there **denies** the command instead of prompting. A session whose preset uses
  `never` behaves the same way.
- Unattended runs (headless, unanswered scheduled tasks) fail closed.
- Rules are profile-wide: they cover every session and subagent of this profile.

## Install

From this repository checkout, link the package into the profile:

```sh
dsh plugin --profile web add /abs/path/to/plugins/dsh/command-policy
```

From a Git repository, pin a full commit and name the package directory:

```sh
dsh plugin --profile web add 'git+https://github.com/<you>/<repo>.git#<40-char-commit>&path:/plugins/dsh/command-policy'
```

Both forms are also available through **Plugins → Add plugin** in the Web UI.
To disable, switch the bundle off in **Plugins**; to remove it, use the same
page's uninstall action or `dsh plugin --profile web remove @jackie/dsh-command-policy`.

## Configuration storage

Rules live in this plugin's `Config` as volatile fields, so the Plugins page
writes them into the profile's `cordis.patch.yml` through the Settings service
and the running plugin picks them up in place. They survive reinstalling or
upgrading the package.
