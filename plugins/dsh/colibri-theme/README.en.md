# @jackie/dsh-colibri-theme

[中文](README.md)

The **[colibri.vim](https://github.com/archseer/colibri.vim)** palette (Helix editor's default theme) as a DSH Web theme. While this bundle is enabled it layers colibri's purple/lavender colors over the interface; Settings' light/dark/system choice still works and selects colibri's light or dark variant.

Requires DSH 0.4.0-rc.1 or later in the 0.4.x line (see `engines.dsh` in
`package.json`).

## How it works

DSH's theme layer lets a plugin stack CSS-variable overrides with `ctx.theme.overrideTokens(source, tokens)`. Every token carries both a `light` and a `dark` value, so:

- Light appearance → colibri's light variant;
- Dark (or system dark) → colibri's dark variant, the Helix default look;
- Disabling the bundle removes the layer and restores the DSH palette;
- It is not a Settings Appearance entry — third-party DSH themes are override layers, and the bundle is the switch.

## Coverage

- Surfaces: `bg-base`, `layer-1/2/3`, overlay, sidebar, inputs, menus, cards, code blocks, toast/tooltip, hovercard, illustration colors.
- Text: primary/secondary/tertiary/caption/link/brand/menu and hovercard labels.
- Borders: `l1–l4`, selected, inverted.
- Accents and interaction: brand, primary/info buttons, ghost/floating states, hover/active fills, scrollbar, switch thumb, trajectory accent.
- States and charts: success/error/warn/idle/done/business and the three chart colors.
- Code: diff colors, JSON tree, and Shiki syntax tokens (constant/string/comment/keyword/parameter/function/punctuation/link).

Not every token is overridden: masks, some toolbar/brand illustrations, and a few component-private colors keep DSH defaults. Fonts and sizes are untouched.

## Enable and disable

Enable it on the **Plugins** page after installing; it applies on the next page load. Disabling or removing it restores the default theme immediately.

```sh
dsh plugin --profile web add /abs/path/to/plugins/dsh/colibri-theme
```

or a pinned Git subdirectory:

```sh
dsh plugin --profile web add 'git+https://github.com/<you>/<repo>.git#<40-char-commit>&path:/plugins/dsh/colibri-theme'
```

The Web UI's **Plugins → Add plugin** accepts both. Disable from the Plugins page; remove with `dsh plugin --profile web remove @jackie/dsh-colibri-theme`.

## Notes

- Colors come from colibri.vim's dark and light branches; the dark branch is the Helix default look, the light branch is its translation (a few state colors adjusted for readability).
- Editing `client.js` takes effect after a page refresh (plain browser bundle; HMR may not rebuild it).
- Only colors change: layout, fonts, and icon shapes stay untouched.
