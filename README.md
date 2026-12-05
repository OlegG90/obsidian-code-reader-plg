# Code Reader

Obsidian plugin: open code and plain-text files that Obsidian does not open natively
(`.py`, `.js`, `.json`, `.yaml`, `.cpp`, `.java`, …) **read-only**, inside Obsidian.

- Known language → syntax highlighting (CodeMirror 6, read-only: line numbers, folding, search).
- Unknown language → monospaced plain text, like a code block in a note.
- Binary files → Obsidian's default behaviour, untouched.

Design rule: the plugin touches nothing outside its own view — no markdown post-processors,
no editor extensions, no overriding of built-in views.

Status: scaffold, work in progress.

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

MIT. Bundled CodeMirror language packages are MIT-licensed by their authors.
