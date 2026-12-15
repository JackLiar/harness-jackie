# @jackie/dsh-command-policy

[中文](README.md)

Ask the user before matching shell commands run. Defaults cover `git commit`,
`git push`, `git merge`, and `git rebase`. Rules can be added, edited, removed,
and switched on or off on this plugin's row page under **Plugins**, and
project-level rules can be added in the project's `.dsh/command-policy.json`.

## Use

1. Install the bundle (see below) and enable it in **Plugins**.
2. Open **Plugins → Installed → Command policy → Components** and select the
   **Command policy** row to open its configuration page.
3. Add, edit, or delete rules, use the switch in front of each rule to turn it
   on or off, choose what unmatched commands do, and select **Save**. Changes
   apply on the next tool call; no restart is needed.

Each rule is a `pattern`, an `action`, and an on/off switch (the config's
`enabled`, `true` by default):

| Action | Behavior |
|---|---|
| `ask` | The command asks for your approval before it runs. |
| `allow` | The command runs without asking. |
| `deny` | The command never runs; the model receives an error. |

Rules are matched in order and **the last matching rule wins**, so append a
narrower rule to override a broader one. The shipped defaults are four `ask`
rules (the git commands above); unmatched commands default to `allow`.

- A rule switched off stays in the configuration (`enabled: false`) and simply
  takes no part in matching; switching it back on restores it without retyping.
- A switched-off rule may temporarily have no pattern; it needs a non-empty
  `pattern` before it can be switched back on and saved.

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

## Project-level policies

Besides the profile's global rules, a project can add `.dsh/command-policy.json`
at its root to extend the policy for that project:

```json
{
  "rules": [
    { "pattern": "npm publish", "action": "deny" },
    { "pattern": "git push --force", "action": "deny", "enabled": true }
  ],
  "defaultAction": "ask"
}
```

- The project root follows the DSH convention: walk up from the command's
  effective working directory (the session's current directory, or the
  `workdir` argument of `bash`/`pwsh`) to the nearest directory containing
  `.git`; without one, the working directory itself. Put the file in that
  project's `.dsh/` directory.
- Effective rules are the enabled global rules (in order) followed by the
  enabled project rules (in file order), and **the last matching rule wins**.
  Project rules can therefore add or tighten rules, or use `allow` to override a
  global `ask`/`deny`. A project `defaultAction` overrides the global default;
  omitting it inherits the global one.
- Project rules have the same shape as global rules and also accept `enabled`
  (default `true`). Omitting `rules` overrides only `defaultAction`; unknown
  fields are ignored.
- The project file is read on every tool call; the parsed result is cached by
  file mtime/size, so edits apply on the next call, deleting the file returns to
  global rules only, and no restart is needed.
- A missing file, a non-object JSON document, a file over 256 KiB, or a read
  failure ignores that project's policy (warning once per file version), keeps
  the global rules, and never breaks command execution. Invalid rule entries are
  skipped individually with a warning.
- Only local tool calls use project policies: without an Agent session, or when
  the tool runs on a remote execution host, only global rules apply.
- The project file ships with the repository and can relax global rules; use it
  only in repositories you trust.

## Limitations

- This is a string policy, not a kernel boundary: commands inside scripts,
  aliases, `find -exec`, PTC `run_code` child processes, MCP tools, and terminal
  tools can bypass it. Keep the sandbox mode as the hard boundary.
- Delegated child agents pin the approval policy to `never`, so an `ask` rule
  there **denies** the command instead of prompting. A session whose preset uses
  `never` behaves the same way.
- Unattended runs (headless, unanswered scheduled tasks) fail closed.
- Global rules are profile-wide: they cover every session and subagent of this
  profile; project rules only extend commands run locally in that project.
- A project policy is chosen from the command's starting directory: a `cd` into
  another repository or subdirectory inside the command string does not switch
  which project configuration applies.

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

## Tests

```sh
node --test plugins/dsh/command-policy/test/*.mjs
```

## Configuration storage

Global rules live in this plugin's `Config` as volatile fields, so the Plugins
page writes them into the profile's `cordis.patch.yml` through the Settings
service and the running plugin picks them up in place. They survive reinstalling
or upgrading the package. Project rules live in each project's
`.dsh/command-policy.json` and are never written to the profile.
