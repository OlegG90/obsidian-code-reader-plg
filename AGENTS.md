# Working on Code Reader

Instructions for coding agents (and people) changing this repository. `CLAUDE.md` adds what is specific
to Claude Code.

## The project

Code Reader (`code-reader`) is an Obsidian community plugin: it opens code and plain-text files that Obsidian
does not open natively (`.py`, `.js`, `.json`, `.yaml`, `.cpp`, …) inside Obsidian, **read-only by default**
with an opt-in simple edit mode. Known language → syntax highlighting; unknown → monospaced plain text;
binary files → a short note instead of the content. It is listed in the community directory.

| Path | What |
|---|---|
| `src/main.ts`, `settings.ts` | The plugin: registering the extensions, commands, the settings tab |
| `src/view.ts`, `editor.ts`, `languages.ts` | The view, its CodeMirror editor, the languages |
| `src/decode.ts`, `edit.ts` | Bytes to text and back: encodings, byte-exact saving |
| `styles.css`, `manifest.json` | Styles and the plugin's metadata, published with `main.js` |
| `versions.json` | Which Obsidian version each release needs |
| `docs/spec.md` | What the plugin does and why |
| `test` | Tests of `decode.ts` and `edit.ts`, on made-up bytes |
| `esbuild.config.mjs`, `test.mjs`, `deploy.mjs`, `clean.mjs` | Build, test runner, copy into a vault, removal of the build |
| `.github/workflows` | `build.yml` (every pull request), `audit.yml` (known vulnerabilities), `release.yml` (releases) |

**`docs/spec.md` is the specification:** what the plugin does, and the decisions behind it. Read it before
designing a feature, and change it in the same pull request as the behaviour. The history of the project and of
its publication is in the maintainer's Obsidian vault, in Ukrainian:
`40 Проєкти/Obsidian-Projects/CodeReader/CodeReader.md`.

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
- `manifest.json` description ≤ 250 characters, ends with a period, no "Obsidian", no emoji. `id` never
  changes; `name` has neither "Obsidian" nor "Plugin".
- Code bundled into `main.js` is credited with its licence in the README.
- `minAppVersion` = the highest `@since` among the APIs used (check
  `node_modules/obsidian/obsidian.d.ts`); anything newer than it must be guarded at runtime.

## Other rules

- **English** for code, comments, commit messages and PRs.
- **Write like the surrounding code.** The project uses no formatter; don't run one, and keep each file's
  line endings.
- `main.js` and `node_modules/` are gitignored; `package-lock.json` is committed.
- Never commit secrets or files of a real vault. Tests and checks use made-up files.
- Delete or overwrite files, branches, tags or data only after the maintainer confirms. A task's own branch
  goes after its merge without asking.

## Workflow

Every change goes through a branch and a pull request; nothing is committed to `main` directly.

0. **Record first, then do.** The task has a ticket on the board before the first edit: `todo`, with a
   description and acceptance criteria. Set it to `progress` before starting. No ticket, no work; a small
   fix needs one line. Work found on the way gets a ticket of its own. A GitHub issue from a user gets a
   ticket that links to it.
1. **Requirements.** Work out what is asked for, what it changes for the user, and what is unclear. Compare
   it with the spec and with what the plugin already does. Ask before writing code.
2. **Sync:** `git fetch`, switch to `main`, `git pull --ff-only`. If the checkout has uncommitted changes,
   stop and ask; never stash or discard them silently.
3. **Branch** from the updated `main`: `feat/…`, `fix/…`, `docs/…`, `ci/…`, `chore/…`.
4. **Implement** on that branch, with tests where decoding or saving changes, and update
   `docs/spec.md` when the behaviour changes and the README when users see it.
5. **Review** the branch diff for bugs, against the spec and the directory rules, and fix what the review
   confirms.
6. **Simplify:** a quality pass over the diff, with no change in behaviour.
7. **Pull request** against `main`, never against another branch. Say what changed and why, and how it was
   verified: the build and the tests, plus what was checked in Obsidian on the desktop and on the phone, and what wasn't.
   Note any breaking change, such as a renamed command id or setting; `Closes #n` when there is an issue.
   The checks must be green; a red one is fixed, not bypassed.
8. **Merging is the maintainer's call.** Before anything that depends on a merge (a tag, deleting a
   branch), check that `gh pr view <n> --json state` says `MERGED` and that the branch's last commit is in
   `main`. After the merge, sync `main`, delete the branch and set the ticket to `done`.

Pull requests of Dependabot need no ticket. The maintainer merges them once the checks are green; one that
needs changes in the code gets a ticket first. The checks don't run `release.yml`: an update of an action used
only there shows its effect at the next release.

A milestone closes when the maintainer has walked its scenario in Obsidian, not when the checks pass.

## Board

The tickets are in the maintainer's vault, in Ukrainian: `40 Проєкти/Obsidian-Projects/CodeReader/Board`. The
rules of that folder are in the `AGENTS.md` beside it. Without access to the vault, say in the pull request
which ticket it needs.

## Building and checking

```bash
npm install
npm run dev           # watch build
npm run build         # type-check (src and test) + production bundle
npm test              # the tests, with Node's own runner
npm run build:deploy  # build + copy manifest.json, main.js, styles.css into the vault
npm run clean         # remove main.js, the only build output
```

- `deploy.mjs` copies into `.obsidian/plugins/code-reader/` of the vault in `OBSIDIAN_VAULT`, by default the
  maintainer's own. It replaces the plugin that the maintainer uses, so ask before running it.
- **CI** runs on every pull request: types, the production build and the tests, `clean` with a new build
  after it, and an audit of the dependencies.
- **The tests cover what could damage a user's file:** decoding, and turning an edited text back into the
  same bytes. A change there comes with a test. `CodeView` and the conflict dialog are not covered: when
  saving changes in the view, check it in Obsidian.
- **Check a change in Obsidian** before the pull request: desktop, and the phone when it touches the view.

### Dependencies

Everything is a dev dependency, but the language packs end up in `main.js`, so the audit covers all of them.
`obsidian` pins the exact versions of `@codemirror/state` and `@codemirror/view` that it works with, and
`npm ci` fails on others. Dependabot leaves these three alone; raise them together by hand, and check
`minAppVersion` when the API moves. The other updates it doesn't offer are in `.github/dependabot.yml`, with
the reasons.

## Versions and releases

1. On a branch, bump `manifest.json`, `package.json` (with `package-lock.json`) **and** `versions.json`
   (`"X.Y.Z": "<minAppVersion>"`); open a PR and wait for the maintainer to merge it.
2. Tag the merged commit with the exact version, **no `v` prefix**, and push the tag.
3. `release.yml` publishes `main.js`, `manifest.json` and `styles.css` with artifact attestations.

The directory reads `manifest.json` at HEAD of `main`, so it must agree with the latest release: tag soon
after the merge.
