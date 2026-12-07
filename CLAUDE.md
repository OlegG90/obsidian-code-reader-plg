# Code Reader — working notes for AI agents

Obsidian plugin (`code-reader`): open code and plain-text files that Obsidian does not open
natively (`.py`, `.js`, `.json`, `.yaml`, `.cpp`, …) inside Obsidian, **read-only by default**
with an opt-in simple edit mode.
Known language → syntax highlighting; unknown → monospaced plain text; binary files →
Obsidian's default behaviour, untouched.

## Spec lives outside this repo

The spec, architecture and the community-publication checklist are in the owner's vault:
`C:\Workspace\Library\Obsidian\myVault\40 Проєкти\Obsidian-Projects\CodeReader\CodeReader.md`
(Ukrainian). Read it before designing a feature, and update it in the same change when a
design decision changes. Code, comments, commits and PRs are in English.

## Why this plugin exists — the rule that matters most

It replaces two plugins the owner disabled for lag, errors and broken highlighting:
- *Custom File Extensions* registers code extensions on the **built-in markdown view**, so
  code is parsed and indexed as a note, and it pokes the internal `viewRegistry`.
- *Code Space* is a 2.3 MB bundle that hooks a markdown post-processor into **every** note.

Therefore:
- **Own `FileView`, never the markdown view.** Code never goes through the markdown parser.
- **Touch nothing outside that view**: no `registerMarkdownPostProcessor`, no
  `registerEditorExtension`, no overriding built-in views, **no internal APIs**.
- **Register each extension separately, inside `try/catch`.** One taken by core or another
  plugin is skipped and reported in settings — never an uncaught error.
- **Cheap `onload`**: registration only. Language setup happens on first open of that language.
- **Errors never escape the view**: any failure (encoding, size, highlighting) falls back to
  plain monospaced text with a notice at the top, never an empty tab.
- Large files: CodeMirror's virtual scrolling plus a size limit with "show all".

## Rendering

**CodeMirror 6**, read-only unless edit mode is on (`EditorState.readOnly` / `EditorView.editable`
in a `Compartment`, `src/edit.ts` for saving byte-exact): line
numbers, folding, search. Theme from Obsidian CSS variables (light and dark).

`@codemirror/*` and `@lezer/*` core packages are **external** in `esbuild.config.mjs` — Obsidian
provides them, and a second bundled copy breaks CM6 ("multiple instances of
@codemirror/state"). Only language packs are bundled. A community plugin ships as **one
`main.js`** (no code splitting), so every bundled language costs bundle size — keep the set
deliberate.

## Desktop and mobile

One bundle for Electron and the mobile WebView: `isDesktopOnly: false`, no Node.js APIs.
Anything desktop-only ("open in default app") sits behind `Platform.isDesktopApp`. No regex
lookbehind (older iOS WebViews).

## Community directory rules (apply from the first line)

- `createEl` / `createDiv`, never `innerHTML` / `outerHTML` / `document.createElement`.
- No inline styles — classes in `styles.css` built on Obsidian CSS variables.
- `this.app`, not the global `app`; `getActiveViewOfType`, not `workspace.activeLeaf`;
  `normalizePath` for user-supplied paths.
- Everything through `registerEvent` / `registerDomEvent` / `register`; do **not**
  `detachLeavesOfType` in `onunload`.
- Command `id`/`name` must not contain the plugin id/name; **no default hotkeys**. Renaming a
  command id later breaks users' hotkeys — get it right before listing.
- Settings headings via `setHeading()`, without the words "settings"/"general"; UI text in
  sentence case.
- No `console.log` in production; no unnecessary type assertions; no `builtin-modules`
  package (use `builtinModules` from `node:module`).
- No network. If ever needed: `requestUrl` only, and disclose it in the README.
- `manifest.json` description ≤ 250 characters, ends with a period, no "Obsidian", no emoji.
- `minAppVersion` = the highest `@since` among the APIs used (check
  `node_modules/obsidian/obsidian.d.ts`); anything newer than it must be guarded at runtime.

## Build, deploy, release

```bash
npm install
npm run dev           # watch build
npm run build         # type-check + production bundle
npm run build:deploy  # build + copy manifest.json, main.js, styles.css into the vault
```

`deploy.mjs` takes the vault from `OBSIDIAN_VAULT`, defaulting to the owner's vault, and copies
into `.obsidian/plugins/code-reader/`.

Releasing: bump `manifest.json`, `package.json` **and** `versions.json`
(`"X.Y.Z": "<minAppVersion>"`), merge the PR, then tag the merged commit with the exact
version — **no `v` prefix** — and push the tag. `release.yml` publishes `main.js`,
`manifest.json`, `styles.css` with artifact attestations. The directory reads `manifest.json`
at HEAD of `main`, so it must agree with the latest release.

## Working in this repo

- Changes go on a branch (`feat/…`, `fix/…`, `docs/…`) and land through a PR; never commit
  to `main` directly.
- `main.js` and `node_modules/` are gitignored; `package-lock.json` is committed.
- Push over SSH (the HTTPS credential lacks push rights).
