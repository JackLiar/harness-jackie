# @jackie/dsh-command-policy

[中文](README.md)

Ask the user before matching shell commands run. Defaults cover `git commit`,
`git push`, `git merge`, and `git rebase`. Rules can be added, edited, removed,
and switched on or off on this plugin's row page under **Plugins**, and
project-level rules can be added in the project's `.dsh/command-policy.json`.

Requires DSH 0.4.0-rc.1 or later in the 0.4.x line (see `engines.dsh` in
`package.json`).

## Use

1. Install the bundle (see below) and enable it in **Plugins**.
2. Open **Plugins → Installed → Command policy → Components** and select the
   **Command policy** row to open its configuration page.
3. Add, edit, or delete rules, use the switch in front of each rule to turn it
   on or off, choose what unmatched commands do, and select **Save**. Changes
   apply on the next tool call; no restart is needed.

Each rule is a `pattern`, an `action`, and an on/off switch (the config's
`enabled`, `true` by default). A `pattern` matches the leading words of a
command by default, or is a regular expression when it starts with `re:`
(see "Regular expressions" below); a `deny` rule can also carry an optional
`reason` (see "Rejection reasons" below):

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

### Rejection reasons

A rule whose action is `deny` may also carry an optional **rejection reason**,
entered in a multi-line field under the rule on its configuration page. When the
command is blocked automatically, it does not run, and the reason is placed in
the tool failure the model receives, together with an instruction to change its
approach and keep going instead of repeating the command or trying to work
around the rule; it should involve the user only when no alternative can
satisfy the reason. Rules without a reason keep the original refusal text
(do not retry; ask the user to run it or explain why).

- The reason is used only when `action` is `deny`; a reason on an `ask` or
  `allow` rule is ignored and dropped when the rules are saved. The
  unmatched-command `defaultAction` is not a rule and has no reason field.
- Leading and trailing whitespace is trimmed; at most 500 characters are kept
  and longer text is truncated (the configuration field also stops at 500).
- The reason may contain line breaks and becomes plain text in the model
  conversation; do not put anything there you would not show the model.
- When an `ask` rule is denied automatically in a subagent or under the `never`
  approval policy, the model sees DSH's own generic refusal text; the plugin
  does not carry the rule's reason into that path.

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

### Regular expressions

A `pattern` starting with `re:` is a JavaScript regular expression tested
directly against the raw `command` text of the tool call (leading and trailing
whitespace trimmed). This reaches across commands in one call, for example when
`git add` and `git commit` must not both appear:

- `&&` from `git add` to `git commit`: `re:git\s+add\b.*&&.*git\s+commit\b`
- both in the same call, in any order and joined any way:
  `re:(?=.*git\s+add\b)(?=.*git\s+commit\b)`

Regex rules compile with the fixed `s` flag (`.` crosses line breaks) and stay
case-sensitive; `g` and `y` are not used. An unanchored expression matches
anywhere in the text; `^` and `$` anchor the whole trimmed command, not
individual lines. Whitespace between `re:` and the expression, and at the
expression's ends, is trimmed. The raw text still contains wrappers (`sudo`,
`env`), quotes, git global options such as `git -C …`, and nested `bash -c`
commands, so the regex must cover those variants itself; use the plain word
pattern for simple per-command rules, since it strips wrappers, normalizes git
subcommands, and expands nested commands. Regex and word rules may be mixed in
one table and **the last matching rule wins** for both. `re:` is a reserved
prefix; an enabled rule with an empty or invalid regex is skipped with a
warning (disabled rules are never compiled), and the configuration page
validates it before saving. Regexes are user-authored and run in the Host
process: avoid patterns with heavy backtracking.

In `.dsh/command-policy.json` backslashes must be JSON-escaped (write `\\s` and
`\\b` in the file), for example
`{ "pattern": "re:git\\s+add\\b.*&&.*git\\s+commit\\b", "action": "deny" }`;
invalid JSON makes the whole project policy ignored. The configuration page
field takes a single backslash.

## Project-level policies

Besides the profile's global rules, a project can add `.dsh/command-policy.json`
at its root to extend the policy for that project:

```json
{
  "rules": [
    { "pattern": "npm publish", "action": "deny", "reason": "Publishing is done by the user by hand; just commit the code when done." },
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
  (default `true`), `reason` (a rejection reason, used the same way as on
  global rules), and the `re:` regex form. Omitting `rules` overrides only
  `defaultAction`; unknown fields are ignored.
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
  `never` behaves the same way. DSH generates that refusal text, so the rule's
  `reason` is not passed to the model on this path.
- Unattended runs (headless, unanswered scheduled tasks) fail closed.
- Global rules are profile-wide: they cover every session and subagent of this
  profile; project rules only extend commands run locally in that project.
- A project policy is chosen from the command's starting directory: a `cd` into
  another repository or subdirectory inside the command string does not switch
  which project configuration applies.
- A regex rule sees only the raw command text: it does not get the word
  pattern's wrapper stripping, quote cleanup, git global-option skipping, or
  nested-command expansion, so cover those variants in the regex. Regexes have
  no timeout; a pattern with heavy backtracking can slow one tool call.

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
