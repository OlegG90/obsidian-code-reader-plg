# Code Reader

Obsidian plugin: open code and plain-text files that Obsidian does not open natively
(`.py`, `.js`, `.json`, `.yaml`, `.cpp`, `.java`, …) **read-only**, inside Obsidian.

- Known language → syntax highlighting on read-only CodeMirror 6: line numbers, folding,
  search (Ctrl/Cmd+F inside the view).
- Unknown language → monospaced plain text.
- Binary files (NUL bytes near the start) → a short note and, on desktop, "Open in default app".

Design rule: the plugin touches nothing outside its own view — no markdown post-processors,
no editor extensions, no overriding of built-in views, no internal APIs. Code files never go
through the markdown parser or the note index.

## Features

- **Extensions.** Default set: `py js ts json yaml yml toml ini env xml html css sh ps1 cpp java`.
  Add or remove extensions and pick each one's language in the settings. An extension that
  Obsidian or another plugin already handles is skipped and marked in the settings, never an
  error. Removing an extension takes effect after the plugin is reloaded.
- **Languages.** Python, JavaScript, TypeScript, JSON, YAML, TOML, INI / properties, XML, HTML,
  CSS, Shell, PowerShell, C / C++, Java; anything else as plain text.
- **Encoding.** UTF-8 (with or without BOM) and UTF-16 with BOM are detected. A file that is not
  valid UTF-8 is shown in the fallback encoding from the settings (default Windows-1251), with a
  note. The encoding of the open file can be switched in the bar at the top of the view.
- **Large files.** Above the size limit (default 1 MB) the view shows the beginning of the file
  and a "Show all" button.
- **Line wrap.** Off by default (horizontal scroll); default in the settings, toggle per view
  from the header button, the view menu or the "Toggle line wrap" command.
- **Copy path** (vault-relative) and, on desktop, **Open in default app**.
- Theme follows Obsidian's CSS variables, light and dark.

Not in this version: dot-files (`.env`, `.gitignore` — Obsidian does not index them), embedding
`![[file.yaml]]` in notes, files without an extension, editing.

## Build

```
npm install
npm run build:deploy   # builds and copies into <vault>/.obsidian/plugins/code-reader/
```

## Disclosures

- No network access, no telemetry, no ads.
- Reads only files inside the vault; nothing is written.
- "Open in default app" (desktop only) hands the file to the operating system.

## License

MIT. Bundled third-party code, all MIT-licensed: CodeMirror language packages
(`@codemirror/lang-*`, `@codemirror/legacy-modes`) and their Lezer grammars (`@lezer/*`),
© Marijn Haverbeke and contributors.
