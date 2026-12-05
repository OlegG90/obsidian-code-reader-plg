import { DropdownComponent, FileSystemAdapter, FileView, type Menu, Notice, Platform, Scope, type TFile, type WorkspaceLeaf } from "obsidian";
import { Compartment, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { openSearchPanel } from "@codemirror/search";
import { decodeBytes, ENCODINGS } from "./decode";
import { buildState, wrapExtension } from "./editor";
import { isStreamLanguage, languageLabel, loadLanguage, PLAIN } from "./languages";
import type CodeReaderPlugin from "./main";

export const VIEW_TYPE = "code-reader";

interface ElectronShell {
	shell: { openPath(path: string): Promise<string> };
}

function errorMessage(err: unknown): string {
	return err instanceof Error ? err.message : String(err);
}

function countLines(text: string): number {
	let n = 1;
	for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) n++;
	return n;
}

function formatSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
	return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** Desktop only: hands the file to the system's default application. */
export function openInDefaultApp(app: CodeReaderPlugin["app"], file: TFile): void {
	if (!Platform.isDesktopApp) return;
	const adapter = app.vault.adapter;
	if (!(adapter instanceof FileSystemAdapter)) return;
	// Loaded lazily and only on desktop; the module does not exist on mobile.
	const electron: ElectronShell = require("electron");
	electron.shell
		.openPath(adapter.getFullPath(file.path))
		.then((err) => {
			if (err) new Notice(`Could not open the file: ${err}`);
		})
		.catch((err: unknown) => new Notice(`Could not open the file: ${errorMessage(err)}`));
}

export function copyPath(file: TFile): void {
	navigator.clipboard.writeText(file.path).then(
		() => new Notice("Path copied"),
		() => new Notice("Could not copy the path"),
	);
}

/** Read-only viewer for one code or plain-text file. */
export class CodeView extends FileView {
	private editor: EditorView | null = null;
	private readonly wrapCompartment = new Compartment();
	private wrap = false;
	/** Encoding the user picked for the open file; null = detect. */
	private forcedEncoding: string | null = null;
	private showAll = false;
	/** Guards against an older, slower render finishing after a newer one. */
	private renderId = 0;

	constructor(
		leaf: WorkspaceLeaf,
		private plugin: CodeReaderPlugin,
	) {
		super(leaf);
		// Obsidian's own Ctrl/Cmd+F targets the markdown editor; in this view it opens our search.
		// Uppercase "F" also matches the physical key, so non-Latin layouts work too.
		// Set before the leaf activates, which is when Obsidian pushes the view's scope.
		this.scope = new Scope(this.app.scope);
		this.scope.register(["Mod"], "F", () => {
			this.openSearch();
			return false;
		});
	}

	getViewType(): string {
		return VIEW_TYPE;
	}

	getIcon(): string {
		return "file-code";
	}

	getDisplayText(): string {
		return this.file?.name ?? "Code";
	}

	canAcceptExtension(extension: string): boolean {
		return extension in this.plugin.settings.extensions;
	}

	onload(): void {
		super.onload();
		this.contentEl.addClass("code-reader-view");

		this.addAction("copy", "Copy path", () => this.file && copyPath(this.file));
		if (Platform.isDesktopApp) {
			this.addAction("external-link", "Open in default app", () => this.file && openInDefaultApp(this.app, this.file));
		}
		this.addAction("wrap-text", "Toggle line wrap", () => this.toggleWrap());
		this.addAction("search", "Find in file", () => this.openSearch());

		this.registerEvent(
			this.app.vault.on("modify", (file) => {
				if (file === this.file) void this.render();
			}),
		);
	}

	onPaneMenu(menu: Menu, source: string): void {
		super.onPaneMenu(menu, source);
		menu.addItem((item) =>
			item
				.setTitle("Wrap long lines")
				.setIcon("wrap-text")
				.setChecked(this.wrap)
				.onClick(() => this.toggleWrap()),
		);
		menu.addItem((item) =>
			item
				.setTitle("Find in file")
				.setIcon("search")
				.onClick(() => this.openSearch()),
		);
		menu.addItem((item) =>
			item
				.setTitle("Copy path")
				.setIcon("copy")
				.onClick(() => this.file && copyPath(this.file)),
		);
		if (Platform.isDesktopApp) {
			menu.addItem((item) =>
				item
					.setTitle("Open in default app")
					.setIcon("external-link")
					.onClick(() => this.file && openInDefaultApp(this.app, this.file)),
			);
		}
	}

	async onLoadFile(file: TFile): Promise<void> {
		this.forcedEncoding = null;
		this.showAll = false;
		this.wrap = this.plugin.settings.wrapLines;
		await this.render();
	}

	async onUnloadFile(file: TFile): Promise<void> {
		this.renderId++;
		this.clear();
	}

	onunload(): void {
		this.clear();
	}

	toggleWrap(): void {
		this.wrap = !this.wrap;
		this.editor?.dispatch({ effects: this.wrapCompartment.reconfigure(wrapExtension(this.wrap)) });
	}

	openSearch(): void {
		if (!this.editor) return;
		this.editor.focus();
		openSearchPanel(this.editor);
	}

	private clear(): void {
		this.editor?.destroy();
		this.editor = null;
		this.contentEl.empty();
	}

	/** (Re)reads the file and rebuilds the view. Never throws: failures end in plain text or a message. */
	async render(): Promise<void> {
		const file = this.file;
		if (!file) return;
		const id = ++this.renderId;

		let buffer: ArrayBuffer;
		try {
			buffer = await this.app.vault.readBinary(file);
		} catch (err) {
			if (id !== this.renderId) return;
			this.clear();
			this.notice(`Could not read the file: ${errorMessage(err)}`);
			return;
		}
		if (id !== this.renderId) return;

		const scrollTop = this.editor?.scrollDOM.scrollTop ?? 0;
		this.clear();

		try {
			this.renderBuffer(file, buffer, scrollTop);
		} catch (err) {
			// Last resort: something unexpected in decoding or the editor — still show the text.
			this.clear();
			this.notice(`Could not display the file normally (${errorMessage(err)}); showing plain text.`);
			const head = buffer.slice(0, this.plugin.settings.sizeLimitKb * 1024);
			this.contentEl.createEl("pre", { cls: "code-reader-plain", text: new TextDecoder("utf-8").decode(head) });
		}
	}

	private renderBuffer(file: TFile, buffer: ArrayBuffer, scrollTop: number): void {
		const settings = this.plugin.settings;
		const decoded = decodeBytes(buffer, settings.fallbackEncoding, this.forcedEncoding);

		if (decoded.kind === "binary") {
			this.renderBinary(file);
			return;
		}

		// The limit is in KB, applied to decoded characters; the notice counts lines, which stays
		// accurate whatever the encoding.
		let text = decoded.text;
		const limit = settings.sizeLimitKb * 1024;
		const truncated = !this.showAll && text.length > limit;
		let shownLines = 0;
		let totalLines = 0;
		if (truncated) {
			const cut = text.lastIndexOf("\n", limit);
			totalLines = countLines(text);
			text = text.slice(0, cut > 0 ? cut : limit);
			shownLines = countLines(text);
		}

		const langId = settings.extensions[file.extension] ?? PLAIN;
		this.renderBar(langId, decoded.encoding, buffer.byteLength);

		if (decoded.note) this.notice(decoded.note);
		if (truncated) {
			const el = this.notice(
				`Large file: showing the first ${shownLines.toLocaleString()} of ${totalLines.toLocaleString()} lines.`,
			);
			el.createEl("button", { text: "Show all" }, (button) => {
				button.onClickEvent(() => {
					this.showAll = true;
					void this.render();
				});
			});
		}

		let language: Extension | null = null;
		try {
			language = loadLanguage(langId);
		} catch (err) {
			this.notice(`Highlighting for ${languageLabel(langId)} failed (${errorMessage(err)}); showing plain text.`);
		}

		const host = this.contentEl.createDiv({ cls: "code-reader-editor" });
		const create = (lang: Extension | null): EditorView =>
			new EditorView({
				parent: host,
				state: buildState({
					doc: text,
					language: lang,
					// Plain text gets indentation folding too; the name-based colouring finds nothing there.
					stream: lang === null || isStreamLanguage(langId),
					wrap: this.wrap,
					wrapCompartment: this.wrapCompartment,
				}),
			});
		try {
			this.editor = create(language);
		} catch (err) {
			if (language === null) throw err;
			// The language support itself failed: keep the editor, drop the highlighting.
			host.empty();
			host.before(this.notice(`Highlighting for ${languageLabel(langId)} failed (${errorMessage(err)}); showing plain text.`));
			this.editor = create(null);
		}
		if (scrollTop) this.editor.scrollDOM.scrollTop = scrollTop;
	}

	private renderBar(langId: string, encoding: string, size: number): void {
		const bar = this.contentEl.createDiv({ cls: "code-reader-bar" });
		bar.createSpan({ cls: "code-reader-bar-item", text: languageLabel(langId) });

		const encodings: Record<string, string> = { ...ENCODINGS };
		if (!(encoding in encodings)) encodings[encoding] = encoding;
		const dropdown = new DropdownComponent(bar)
			.addOptions(encodings)
			.setValue(encoding)
			.onChange((value) => {
				this.forcedEncoding = value;
				void this.render();
			});
		dropdown.selectEl.addClass("code-reader-encoding");
		dropdown.selectEl.setAttr("aria-label", "Encoding");

		bar.createSpan({ cls: "code-reader-bar-item", text: formatSize(size) });
	}

	private renderBinary(file: TFile): void {
		const stub = this.contentEl.createDiv({ cls: "code-reader-binary" });
		stub.createEl("p", { text: `${file.name} looks like a binary file and is not shown.` });
		if (Platform.isDesktopApp) {
			stub.createEl("button", { text: "Open in default app", cls: "mod-cta" }, (button) => {
				button.onClickEvent(() => openInDefaultApp(this.app, file));
			});
		}
	}

	private notice(message: string): HTMLElement {
		return this.contentEl.createDiv({ cls: "code-reader-notice", text: message });
	}
}
