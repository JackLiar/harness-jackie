# agent-plugins

[中文](README.md)

Personal plugins for AI coding harnesses. Each harness gets its own directory;
the subdirectories are independent packages and are not shared between harnesses.

```
plugins/
├── dsh/            # DeepSeek Harness (dsh) bundles
│   ├── command-policy/
│   ├── gnome-notifier/
│   ├── colibri-theme/   # Web theme using the colibri.vim (Helix default) palette
│   └── session-delete/  # Permanently delete Sessions from the sidebar
└── opencode/       # opencode plugins (not loaded by dsh)

extensions/
└── gnome/
    └── dsh-focus@jackie/   # optional GNOME Shell 42–48 extension: focus the existing Edge window/workspace
```

## DeepSeek Harness plugins

These plugins require DSH 0.4.0-rc.1 or later in the 0.4.x line (`engines.dsh` is
`^0.4.0-rc.1`); DSH 0.2/0.3 are no longer supported.

Every directory under `plugins/dsh/` is a standalone bundle package: it declares
`dsh.bundle.patch` (the Loader patch that inserts its rows), may declare
`dsh.client` for a browser half, and contains no build step and no runtime
dependencies. Host plugins that import packages shipped with dsh declare them
as `peerDependencies`:

- A registry or Git install lands in the profile's own package scope, where the
  dsh installation supplies those packages automatically.
- A local `link:`/`file:` install is resolved from this checkout instead, and
  DeepSeek Harness routes a linked plugin's bare imports through its declared
  `peerDependencies` to the installation's copies. Declaring them (and marking
  them optional, since the installation already carries them) keeps both install
  forms working.

Install one bundle while developing (the Host links the checkout):

```sh
dsh plugin --profile web add "$PWD/plugins/dsh/command-policy"
```

or, from the Web UI, **Plugins → Add plugin** with the absolute directory.
Install a pinned Git version with a package subdirectory:

```sh
dsh plugin --profile web add 'git+https://github.com/<you>/<repo>.git#<40-char-commit>&path:/plugins/dsh/command-policy'
```

The `path:` target must itself be the package root (its own `package.json`).
Only a full 40-character commit plus one `path:` stays updateable from the
Plugins page. Plugin configuration is stored in the profile's
`cordis.patch.yml`, not in the package, so reinstalling does not lose it.

## GNOME Shell extension (optional)

`extensions/gnome/dsh-focus@jackie/` is the optional companion of
`gnome-notifier`: a notification click focuses the existing Edge window and its
workspace instead of opening a new tab. GNOME Shell 42–48 is supported; the
install script picks the 42–44 legacy variant or the 45–48 ES-module variant
from `gnome-shell --version`.

```sh
bash extensions/gnome/dsh-focus@jackie/install.sh
```

After installing, **log out and back in once** (GNOME Shell scans extension
directories only at startup). Until then clicks keep using the `xdg-open`
fallback. See the extension directory's `README.md`.

## opencode plugins

`plugins/opencode/` holds opencode plugins for later use. DeepSeek Harness does
not load them: the two harnesses have different plugin runtimes and APIs.
