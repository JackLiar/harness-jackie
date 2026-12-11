# agent-plugins

[中文](README.md)

Personal plugins for AI coding harnesses. Each harness gets its own directory;
the subdirectories are independent packages and are not shared between harnesses.

```
plugins/
├── dsh/            # DeepSeek Harness (dsh) bundles
│   └── command-policy/
└── opencode/       # opencode plugins (not loaded by dsh)
```

## DeepSeek Harness plugins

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

## opencode plugins

`plugins/opencode/` holds opencode plugins for later use. DeepSeek Harness does
not load them: the two harnesses have different plugin runtimes and APIs.
