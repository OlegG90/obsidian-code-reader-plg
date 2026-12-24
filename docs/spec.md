# Code Reader: specification

What the plugin does and why. A change in behaviour changes this file in the same pull request. How to
install and use the plugin is in the [README](../README.md); the rules for working on the code, among them
those of the community directory, are in [AGENTS.md](../AGENTS.md).

## Purpose

Open code and plain-text files that Obsidian doesn't open natively (`.py`, `.json`, `.yaml`, `.cpp`, …) in a
tab of their own, read-only by default:

- the language is known → syntax highlighting;
- the language is unknown → monospaced plain text;
- the file is binary → a short note instead of the content.

An optional simple edit mode is there to correct a value or add a line in a configuration file without an
external editor, above all on the phone.

### Principles

1. **A view of its own.** Code never goes through the markdown parser or into the index of notes.
2. **Nothing outside that view.** No post-processors, no editor extensions, no replaced built-in views, no
   internal APIs. Notes look the same with the plugin and without it.
3. **Registration that can't fail.** Each extension is registered separately. One that Obsidian or another
   plugin already handles is skipped and marked in the settings.
4. **A cheap start.** `onload` reads the settings and registers things. A language is set up when the first
   file in it opens.
5. **Errors stay in the view.** Whatever goes wrong with the encoding, the size or the highlighting, the user
   sees plain text with an explanation above it, not an empty tab.
6. **Bytes the user didn't touch stay as they were.** A file that can't be written back exactly can't be
   edited.

## Opening a file

### Extensions and languages

- The settings hold an explicit list of extensions, each with a language. There are no wildcards.
- By default: `py js ts json yaml yml toml ini env xml html css sh ps1 cpp java`.
- Languages: C / C++, CSS, HTML, INI / properties, Java, JavaScript, JSON, PowerShell, Python, Shell, TOML,
  TypeScript, XML, YAML, and plain text.
- An extension is lowercase, without the dot, of Latin letters, digits, `_`, `+` and `-`. `md` can't be added.
- Renaming a file to an extension with another language renders it again, unless it has unsaved changes.

### Encoding

The encoding is chosen in this order:

1. the one the user picked for the open file;
2. a byte order mark: UTF-8, UTF-16 LE or UTF-16 BE;
3. a NUL byte in the first 8192 bytes → the file is binary;
4. strict UTF-8;
5. the fallback encoding from the settings (Windows-1251 by default), with a note.

The bar above the file shows the encoding and lets the user switch it; the choice lasts until another file
opens in the tab. An encoding that the platform doesn't support is replaced by UTF-8, and the note says so.
UTF-16 without a mark counts as binary.

### Large files

- Above the size limit (1024 KB by default) the view shows the beginning of the file, up to a line break,
  says how many of the lines are shown, and offers **Show all**.
- The limit is applied to the decoded text, in characters.
- **Show all** holds until another file opens in the tab.

### Binary files

The view shows a note that the file looks binary and, on the desktop, **Open in default app**. There is no bar,
so the encoding can't be switched.

### Failures

- The file can't be read → a message in the view.
- The highlighting fails → the editor without highlighting, with a note.
- Anything else → the beginning of the file as plain UTF-8 text, with a note.

## The view

- CodeMirror 6 with line numbers, folding, bracket matching and search. Only the visible part is drawn.
- The bar above the text shows the language, the encoding, the size and, when there are any, *Unsaved changes*.
- **Colours** come from Obsidian's CSS variables, so the view follows the theme.
- **Wrapping** is off by default. The setting applies to newly opened files, and each tab can switch its own
  until another file opens in it. Wrapped lines keep their indentation, up to 32
  columns.
- **Folding** follows the syntax; for plain text, INI, PowerShell, Shell and TOML it follows the indentation,
  up to 5000 lines in one block.
- **Header buttons:** Find in file, Wrap long lines, Open in default app (desktop only); Edit when
  editing is allowed, and Save while editing.
- **The ⋮ menu** has the same actions next to Obsidian's own file items (Rename, Move, Delete, Open in
  default app).
- **Keys** work only in this view: Ctrl/Cmd+F opens its search, and Ctrl/Cmd+S saves while editing. They work
  in non-Latin keyboard layouts too.
- **A change on disk** renders the file again, unless there are unsaved changes. The scroll position stays; the
  undo history and the folds don't.

### Commands

| Id | Name | Available |
|---|---|---|
| `find-in-file` | Find in file | a Code Reader tab is active |
| `toggle-line-wrap` | Toggle line wrap | a Code Reader tab is active |
| `toggle-editing` | Toggle editing | editing is allowed and the file is shown in the editor |
| `save-changes` | Save changes | while editing |

None has a default hotkey. The ids are public: users bind hotkeys to them, so they don't change.

## Editing

Off by default. **Allow editing** in the settings adds an **Edit** button; a file still opens read-only until
the user clicks it.

- **Only text:** undo and redo, and Tab indents (Escape, then Tab, leaves the editor). No autocomplete, linting
  or formatting.
- **Saving is explicit,** except when the file is closed or Obsidian is left ([below](#conflicts-and-closing)):
  Ctrl/Cmd+S, **Save**, or **Done**, which saves and goes back to read-only. For configuration files this is
  safer than saving while typing.
- **Discard changes** in the ⋮ menu goes back to the text last loaded or saved.
- **The encoding can't be switched** while editing.
- Switching **Allow editing** off ends the editing. A file with unsaved changes keeps them, and **Done**, until
  they are saved or discarded.

### Which files can be edited

A file can be edited when it is:

- shown in full: a save of a truncated file would cut it on disk;
- UTF-8, with or without a mark, that encodes back to exactly the bytes on disk;
- written with one kind of line ending: CRLF, LF or CR. Once CodeMirror has normalised mixed ones, they can't
  be restored.

For any other text file the button is dimmed and says why. A binary file has no button.

### What a save writes

The edited text with the file's own line ending and its byte order mark, if it had one. Nothing is added at the
end of the file. A line break typed in the editor becomes the file's own.

### Conflicts and closing

- Before writing, the bytes on disk are compared with those last read or written. If they differ, a dialog asks:
  **Cancel**, **Discard my changes** or **Overwrite**. After a discard the file is read again.
- When the file changes on disk while there are unsaved changes, a notice says so and the edits stay.
- **Closing the tab, or opening another file in it, saves the changes.** Obsidian gives a view no way to keep
  its tab open, and losing the edits is worse. If there is a conflict then, the dialog has no **Cancel**, and
  dismissing it discards the changes. If the save fails, the changes are lost, and a notice says so.
- **Quitting Obsidian, or closing its window, saves the changes too.** It asks nothing, because Obsidian closes
  after a few seconds whether the user has answered or not. When the file has changed on disk or can't be
  written, the edits go into a new file beside it, `a (unsaved edits).yaml`, and the file itself stays as it is.
  The same happens to the second of two tabs with different edits of one file.
- **On a phone or tablet, leaving Obsidian saves the changes,** because the system may end it in the background:
  switching to another app or locking the screen is enough. The editing goes on after the return. When the file has
  changed on disk, nothing is written and the edits stay in the tab; the next save asks. On the desktop,
  switching windows saves nothing.
- These are the only saves that the user doesn't ask for.
- **Unsaved changes are lost** when the app ends without Obsidian's `quit` event. That is so for *Reload app
  without saving* and for a crash. So are, on a phone or tablet, edits that a
  conflict or an error kept from being saved, when the system ends Obsidian in the background.

## Settings

| Setting | Key | Default |
|---|---|---|
| Wrap long lines | `wrapLines` | off |
| Fallback encoding | `fallbackEncoding` | `windows-1251` |
| Size limit (KB) | `sizeLimitKb` | 1024 |
| Allow editing | `allowEditing` | off |
| File extensions | `extensions` | the list above |

- Each extension in the list says whether it opens in this view or why it was skipped. Removing one takes effect
  after the plugin is reloaded.
- An unusable saved encoding, limit or **Allow editing** is replaced by its default, an unusable extension is
  dropped, and an unknown language means plain text.
- A change of the language, the encoding, the limit or **Allow editing** renders the open files again, except
  those with unsaved changes.

## Platforms

Desktop and mobile share one bundle, without Node APIs. **Open in default app** is the only desktop feature:
on mobile it would need an internal API of Obsidian.

## Limitations

- **Hidden files** (`.env`, `.gitignore`): Obsidian doesn't index names that start with a dot. `prod.env` works.
- **Files without an extension** (`Dockerfile`) are not supported.
- **Embedding** (`![[config.yaml]]`): Obsidian has no public API for it.
- **Obsidian's search** doesn't look inside these files.
- **Editing other encodings** than UTF-8 is not supported: writing them back without loss needs a decision of
  its own.

Possible later: a command that opens a hidden file (through `vault.adapter`, not the internals of the file
explorer), a code block of the plugin's own that shows a file inside a
note, files without an extension.

## Decisions

- **`FileView`, not `EditableFileView`.** The title of the latter renames the file when it loses focus and always
  appends the extension, so `a.py` would become `a.py.py`. The items of the ⋮ menu come from the public
  `file-menu` event instead.
- **`FileView`, not `TextFileView`.** Its automatic saving and its handling of the state don't fit the size limit
  and the plugin's own decoding.
- **Not a code block rendered by Obsidian.** `MarkdownRenderer` draws the whole file, which is slow for a large
  one, and has no line numbers.
- **`vault.modifyBinary` for saving.** Only this way are the bytes, the mark included, written exactly.
- **Search through the view's own `Scope`.** Obsidian takes Ctrl/Cmd+F before CodeMirror sees it. The key is
  registered as an uppercase `F`, which also matches the physical key in other layouts.
- **INI, PowerShell, Shell and TOML are coloured by node name.** They use CodeMirror's legacy modes, whose tags
  come from a copy of `@lezer/highlight` in Obsidian that a plugin can't reach.
- **No "Copy path".** It was removed so that the plugin doesn't touch the clipboard.
- **`minAppVersion` is 1.13.1.** The settings tab and the conflict dialog use APIs of 1.13.0, and the CodeMirror
  packages that older versions of Obsidian provide have not been tested.
