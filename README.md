# Code Reader

Open **code and plain-text files** that Obsidian does not open on its own (`.py`, `.js`,
`.json`, `.yaml`, `.toml`, `.cpp`, `.java`, …) in a regular Obsidian tab, with syntax
highlighting when the language is known. Files open **read-only**; simple editing (change a
value, add a line) can be switched on in the settings.

Works on **desktop and mobile** (Android in particular): one bundle, no Node.js or
native dependencies.

## What it does

- **Opens code where your notes are.** Click a `config.yaml` or `script.py` in the file
  explorer and it opens in a tab instead of an external program.
- **Highlights what it knows.** Python, JavaScript, TypeScript, JSON, YAML, TOML,
  INI / properties, XML, HTML, CSS, Shell, PowerShell, C / C++ and Java. Any other
  extension you add is shown as monospaced plain text.
- **Reads like an editor.** Read-only CodeMirror 6 with line numbers, folding and search
  inside the file. The plugin never writes to a file you haven't edited.
- **Optional simple editing.** With **Allow editing** on, an **Edit** button makes the
  open file editable. A save writes back only what you changed: the file's line endings
  (CRLF, LF), byte order mark and final newline stay as they were. See [Editing](#editing).
- **Handles legacy encodings.** UTF-8 (with or without BOM) and UTF-16 with BOM are
  detected. A file that isn't valid UTF-8 is shown in a fallback encoding (Windows-1251
  by default) with a note. You can switch the encoding of the open file by hand
  (Windows-125x, KOI8-U/R, CP866, ISO-8859-x, GBK, Shift_JIS, EUC-KR, …).
- **Stays fast on big files.** Above a size limit (1 MB by default) it shows the start of
  the file and a **Show all** button. Scrolling stays smooth even with tens of thousands
  of lines.
- **Leaves binary files alone.** A file with one of your extensions that looks binary
  (NUL bytes near the start) is not rendered. You get a short note instead, plus
  **Open in default app** on desktop.
- **Follows your theme**, light or dark, through Obsidian's CSS variables.

## How it differs from similar plugins

Some plugins open code files by registering them on Obsidian's **markdown** view. A
`# comment` then becomes a heading, `_name_` turns italic, and every code file is
parsed and indexed as if it were a note. Others hook into the rendering of **every**
note. Both approaches cost speed and break highlighting.

Code Reader does neither:

- **Its own view.** Code never goes through the markdown parser or the note index.
- **Nothing outside that view.** No markdown post-processors, no editor extensions, no
  replaced built-in views, no internal APIs. Your notes and code blocks render exactly as
  they would without the plugin.
- **No conflicts.** Each extension is registered separately. If Obsidian or another
  plugin already handles it, it is skipped and marked in the settings instead of failing.

Editing is deliberately minimal: no autocomplete, linting or formatting. If you write
code in Obsidian, look for a code editor plugin instead.

## Editing

Off by default. Turn on **Allow editing** in the settings, then click **Edit** (pencil) in
a Code Reader tab's header.

- **Save** with Ctrl/Cmd+S, the **Save** button, or **Done**, which saves and goes back to
  read-only. **Discard changes** in the tab's ⋮ menu reverts to the last saved text.
  Unsaved changes show as *Unsaved changes* in the bar above the file.
- **Closing the tab**, opening another file in it or quitting Obsidian saves pending
  changes, since Obsidian gives a tab no way to ask first. If the file has changed on disk
  when you quit, your edits go into a copy beside it, `a (unsaved edits).yaml`.
  On a phone or tablet, switching to another app saves them too, since the system may end
  Obsidian in the background; if the file has changed on disk, they stay in the tab until
  you save.
- **Changed elsewhere?** If the file changes on disk while you edit it, saving asks
  whether to overwrite it or discard your changes.
- **Only files that can be written back exactly** are editable: UTF-8 (with or without
  BOM) shown in full, with one kind of line ending. Other encodings, files above the size
  limit (until **Show all**) and files that mix CRLF and LF stay read-only; the Edit
  button says why.

## Commands

| Command | What it does |
|---|---|
| **Find in file** | Opens search in the current file |
| **Toggle line wrap** | Wraps long lines in the current file (or stops wrapping them); wrapped lines keep their indentation |
| **Toggle editing** | Edit / Done for the current file (with **Allow editing** on) |
| **Save changes** | Saves the current file while editing |

The commands work only while a Code Reader tab is active. None has a default hotkey;
inside a Code Reader tab, Ctrl/Cmd+F opens its search and, while editing, Ctrl/Cmd+S saves.
The same actions, plus (on desktop) **Open in default app**, are in the
tab header and the tab's ⋮ menu, next to Obsidian's own file items (**Rename**, **Move file to**,
**Delete file** and so on).

## Settings

| Setting | Default | Notes |
|---|---|---|
| Wrap long lines | off | Default for newly opened files; each tab can switch it |
| Fallback encoding | Windows-1251 | Used when a file is not valid UTF-8 and has no BOM |
| Size limit (KB) | 1024 | Larger files show their beginning plus **Show all** |
| Allow editing | off | Adds the **Edit** button; see [Editing](#editing) |
| File extensions | `py js ts json yaml yml toml ini env xml html css sh ps1 cpp java` | Pick a language per extension or add your own (e.g. `log` as plain text). Each extension shows whether it is registered or why it was skipped |

Removing an extension takes effect after the plugin is reloaded.

## Known limitations

- **Hidden files** such as `.env`, `.gitignore` or `.editorconfig` can't be opened:
  Obsidian doesn't index files whose names start with a dot. Files with a normal name
  and such an extension (`prod.env`) work.
- **Files without an extension** (`Dockerfile`, `Makefile`) are not supported.
- **UTF-16 without a byte order mark** looks binary and is not shown.
- **Embedding** a file in a note (`![[config.yaml]]`) is not supported. Obsidian has no
  public API for it, and the plugin doesn't use internal ones.
- **Obsidian's search** does not search inside these files; that is up to Obsidian.

## Installation

In Obsidian: *Settings → Community plugins → Browse → Code Reader*.

Or install it with [BRAT](https://github.com/TfTHacker/obsidian42-brat) from this
repository, or by hand: download `manifest.json`, `main.js` and
`styles.css` from the [latest release](../../releases/latest) into
`<your vault>/.obsidian/plugins/code-reader/`, then enable the plugin.

## Disclosures

- No network access, no telemetry, no ads.
- Reads and writes only files inside the vault. Writes only to save your edits, to the file
  itself or to a copy beside it (editing is off by default).
- **Open in default app** (desktop only) hands the file to your operating system.

## Development

```bash
npm install
npm run dev           # watch build
npm run build         # type-check + production bundle
npm test              # decoding files and saving edits
npm run build:deploy  # build, then copy manifest.json + main.js + styles.css into a vault
npm run clean         # remove main.js, the build output
```

Set `OBSIDIAN_VAULT` to your vault path before deploying (`deploy.mjs` falls back to the
author's path otherwise). There is no live reload on mobile: build on desktop, copy the
plugin folder to the device, then reload the app.

## License

MIT — see [LICENSE](LICENSE).

Bundled third-party code, all MIT-licensed: CodeMirror language packages
(`@codemirror/lang-*`, `@codemirror/legacy-modes`) and their Lezer grammars
(`@lezer/*`), © Marijn Haverbeke and contributors.
