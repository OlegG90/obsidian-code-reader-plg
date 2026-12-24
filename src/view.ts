import { type App, DropdownComponent, FileSystemAdapter, FileView, type Menu, Notice, Platform, Scope, setIcon, setTooltip, type TFile, type WorkspaceLeaf } from "obsidian";
import { Compartment, type Extension, type Text } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { openSearchPanel } from "@codemirror/search";
import { decodeBytes, ENCODINGS } from "./decode";
import { askConflict, type EditTarget, encodeDoc, prepareEdit, sameBytes, unsavedCopyPath } from "./edit";
import { buildState, editExtension, wrapExtension } from "./editor";
import { isStreamLanguage, languageLabel, loadLanguage, PLAIN } from "./languages";
import type CodeReaderPlugin from "./main";

export const VIEW_TYPE = "code-reader";

export function errorMessage(err: unknown): string {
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
function openInDefaultApp(app: App, file: TFile): void {
	if (!Platform.isDesktopApp) return;
	const adapter = app.vault.adapter;
	if (!(adapter instanceof FileSystemAdapter)) return;
	// Imported lazily and only on desktop: the module does not exist on mobile, so a top-level
	// import would break the shared bundle there.
	import("electron")
		.then(({ shell }) => shell.openPath(adapter.getFullPath(file.path)))
		.then((err) => {
			if (err) new Notice(`Could not open the file: ${err}`);
		})
		.catch((err: unknown) => new Notice(`Could not open the file: ${errorMessage(err)}`));
}

/**
 * What a save does about a conflict. `ask`: asks. `closing`: asks, but the view is going away, so it
 * cannot be put off and nothing re-renders. `background`: keeps the edits in the tab for a later save.
 */
type SaveMode = "ask" | "closing" | "background";

interface ViewAction {
	icon: string;
	title: string;
	run: () => void;
}

/**
 * Viewer for one code or plain-text file; read-only unless editing is allowed and switched on.
 * Not an EditableFileView: its header title renames the file on blur and always appends the
 * extension, so a title that shows the extension would turn a.py into a.py.py.
 */
export class CodeView extends FileView {
	private editor: EditorView | null = null;
	private readonly wrapCompartment = new Compartment();
	private readonly editCompartment = new Compartment();
	/** Edit mode is on; kept across re-renders of the same file. */
	private editing = false;
	/** What saving the shown file needs, or why it cannot be edited; null while editing is not allowed. */
	private edit: EditTarget | string | null = null;
	/** The document as last loaded or saved; differs from the editor's while there are unsaved changes. */
	private saved: Text | null = null;
	private dirty = false;
	/** The save in progress, shared by everyone who asks to save meanwhile. */
	private pendingSave: Promise<boolean> | null = null;
	private pendingMode: SaveMode = "ask";
	private editButton: HTMLElement | null = null;
	private saveButton: HTMLElement | null = null;
	private dirtyEl: HTMLElement | null = null;
	private sizeEl: HTMLElement | null = null;
	private encodingDropdown: DropdownComponent | null = null;
	private wrap = false;
	/** Language the file was last rendered with. */
	private langId = PLAIN;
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
		this.scope.register(["Mod"], "S", () => {
			if (!this.editing) return true;
			void this.save();
			return false;
		});
	}

	/** Set when the shown file can be edited and saved back losslessly. */
	private get target(): EditTarget | null {
		return typeof this.edit === "string" ? null : this.edit;
	}

	/** Why the shown file cannot be edited, when editing is allowed but not possible. */
	private get blocker(): string | null {
		return typeof this.edit === "string" ? this.edit : null;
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

		// addAction puts each new button to the left of the previous one.
		if (Platform.isDesktopApp) {
			this.addAction("external-link", "Open in default app", () => this.file && openInDefaultApp(this.app, this.file));
		}
		for (const action of this.viewActions().reverse()) this.addAction(action.icon, action.title, action.run);
		this.saveButton = this.addAction("save", "Save", () => void this.save());
		this.editButton = this.addAction("pencil", "Edit", () => void this.toggleEditing());
		this.updateEditUi();

		this.registerEvent(
			this.app.vault.on("modify", (file) => {
				if (this.file && file === this.file) void this.onModified(this.file);
			}),
		);
	}

	onPaneMenu(menu: Menu, source: string): void {
		super.onPaneMenu(menu, source);
		// Obsidian's own file items (Rename, Delete, Open in default app…); FileView does not add them.
		if (this.file) this.app.workspace.trigger("file-menu", menu, this.file, source, this.leaf);
		if (this.editAvailable()) {
			const { title, icon, blocked } = this.editAction();
			menu.addItem((item) =>
				item
					.setTitle(title)
					.setIcon(icon)
					.setDisabled(blocked)
					.onClick(() => void this.toggleEditing()),
			);
			if (this.editing) menu.addItem((item) => item.setTitle("Save").setIcon("save").onClick(() => void this.save()));
			if (this.dirty) menu.addItem((item) => item.setTitle("Discard changes").setIcon("undo-2").onClick(() => this.discardChanges()));
		}
		for (const action of this.viewActions()) {
			menu.addItem((item) => {
				item.setTitle(action.title).setIcon(action.icon).onClick(action.run);
				if (action.icon === "wrap-text") item.setChecked(this.wrap);
			});
		}
	}

	/** Actions shown both as header buttons and in the pane menu. */
	private viewActions(): ViewAction[] {
		return [
			{ icon: "search", title: "Find in file", run: () => this.openSearch() },
			{ icon: "wrap-text", title: "Wrap long lines", run: () => this.toggleWrap() },
		];
	}

	async onLoadFile(file: TFile): Promise<void> {
		this.forcedEncoding = null;
		this.showAll = false;
		this.editing = false;
		this.wrap = this.plugin.settings.wrapLines;
		await this.render();
	}

	async onRename(file: TFile): Promise<void> {
		await super.onRename(file);
		// A new extension can mean another language.
		if (this.languageOf(file) !== this.langId) await this.render();
	}

	async onUnloadFile(file: TFile): Promise<void> {
		// Obsidian gives a view no way to keep its tab open, so unsaved edits are saved rather than lost.
		if (this.dirty && !(await this.save("closing"))) new Notice(`Unsaved changes to ${file.name} were discarded.`);
		this.renderId++;
		this.clear();
	}

	onunload(): void {
		if (this.dirty) void this.save("closing");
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

	/** Edit mode on: saves pending changes and switches it off; off: switches it on if the file allows it. */
	async toggleEditing(): Promise<void> {
		if (!this.editor) return;
		if (this.editing) {
			if (this.dirty && !(await this.save())) return;
			this.setEditing(false);
		} else if (this.target) {
			this.setEditing(true);
			this.editor.focus();
		} else if (this.blocker) {
			new Notice(`Cannot edit this file: ${this.blocker}`);
		}
	}

	/**
	 * Writes the edited text back with the file's own line endings and BOM. Resolves to whether it
	 * saved.
	 */
	save(mode: SaveMode = "ask"): Promise<boolean> {
		// A background save gives up on a conflict; whoever wants an answer has to ask for it.
		if (this.pendingSave && this.pendingMode === "background" && mode !== "background") {
			return this.pendingSave.then((saved) => saved || this.save(mode));
		}
		if (!this.pendingSave) this.pendingMode = mode;
		this.pendingSave ??= this.write(mode).finally(() => {
			this.pendingSave = null;
		});
		return this.pendingSave;
	}

	/**
	 * Saves unsaved edits while the app quits. Obsidian waits only a few seconds, too short to answer
	 * a dialog, so edits that conflict with the file or cannot be written to it go into a copy beside it.
	 */
	async saveBeforeQuit(): Promise<void> {
		// A save in progress is quick, unless it is asking about a conflict.
		if (this.pendingSave) await Promise.race([this.pendingSave, sleep(500)]);
		const { file, editor, target } = this;
		if (!file || !editor || !target || !this.dirty) return;
		const { vault } = this.app;
		const bytes = encodeDoc(editor.state.doc, target);
		try {
			const disk = await vault.readBinary(file);
			// Another tab has just saved the same edits.
			if (sameBytes(disk, bytes)) return;
			if (sameBytes(disk, target.disk)) {
				await vault.modifyBinary(file, bytes);
				return;
			}
		} catch {
			// Deleted or not writable: the copy keeps the edits.
		}
		await vault.createBinary(unsavedCopyPath(file.path, (path) => vault.getAbstractFileByPath(path) !== null), bytes);
	}

	private async write(mode: SaveMode): Promise<boolean> {
		const { file, editor, target } = this;
		if (!file || !editor || !target || !this.editing) return false;
		try {
			const disk = await this.app.vault.readBinary(file);
			if (!sameBytes(disk, target.disk)) {
				if (mode === "background") return false;
				const choice = await askConflict(this.app, file.name, mode === "closing");
				if (choice === "discard" && mode === "ask" && this.editor === editor) {
					this.discardChanges();
					void this.render();
				}
				if (choice !== "overwrite") return false;
			}
			const doc = editor.state.doc;
			const previous = target.disk;
			// Set before writing, so the modify event of our own write is recognised and ignored.
			target.disk = encodeDoc(doc, target);
			try {
				await this.app.vault.modifyBinary(file, target.disk);
			} catch (err) {
				target.disk = previous;
				throw err;
			}
			if (this.editor === editor) {
				this.sizeEl?.setText(formatSize(target.disk.byteLength));
				this.saved = doc;
				this.onDocChanged();
			}
			return true;
		} catch (err) {
			new Notice(`Could not save ${file.name}: ${errorMessage(err)}`);
			return false;
		}
	}

	/** Reverts the editor to the last loaded or saved text. */
	discardChanges(): void {
		if (!this.editor || !this.saved) return;
		this.editor.dispatch({ changes: { from: 0, to: this.editor.state.doc.length, insert: this.saved } });
	}

	/** Saves when the app goes to the background; a save already in progress may be asking, so it is not waited for. */
	async saveInBackground(): Promise<void> {
		if (!this.pendingSave) await this.save("background");
	}

	isDirty(): boolean {
		return this.dirty;
	}

	isEditing(): boolean {
		return this.editing;
	}

	/**
	 * The file is shown in the editor (not binary, not the plain fallback) and editing is allowed in
	 * settings — or already on, so Done stays reachable after the setting is switched off mid-edit.
	 */
	editAvailable(): boolean {
		return this.editor !== null && (this.plugin.settings.allowEditing || this.editing);
	}

	/** How the Edit/Done action looks now; `blocked`: the file cannot be edited (see `blocker`). */
	private editAction(): { title: string; icon: string; blocked: boolean } {
		if (this.editing) return { title: "Done", icon: "check", blocked: false };
		return { title: "Edit", icon: "pencil", blocked: this.target === null };
	}

	private setEditing(on: boolean): void {
		this.editing = on;
		this.editor?.dispatch({ effects: this.editCompartment.reconfigure(editExtension(on)) });
		this.encodingDropdown?.setDisabled(on);
		this.updateEditUi();
	}

	private onDocChanged(): void {
		const dirty = this.editor !== null && this.saved !== null && !this.editor.state.doc.eq(this.saved);
		if (dirty === this.dirty) return;
		this.dirty = dirty;
		this.updateEditUi();
	}

	private updateEditUi(): void {
		const { editButton, saveButton } = this;
		if (editButton) {
			const { title, icon, blocked } = this.editAction();
			editButton.toggle(this.editAvailable());
			setIcon(editButton, icon);
			setTooltip(editButton, blocked && this.blocker ? `Cannot edit: ${this.blocker}` : title);
			editButton.toggleClass("code-reader-action-disabled", blocked);
		}
		if (saveButton) {
			saveButton.toggle(this.editing);
			saveButton.toggleClass("code-reader-action-dirty", this.dirty);
		}
		this.dirtyEl?.toggle(this.dirty);
	}

	/** A change on disk: ignored if it is our own save, kept out of unsaved edits, otherwise re-rendered. */
	private async onModified(file: TFile): Promise<void> {
		const target = this.target;
		// A size change alone proves someone else wrote it; only a same-size change needs the bytes compared.
		if (target && file.stat.size === target.disk.byteLength) {
			try {
				if (sameBytes(await this.app.vault.readBinary(file), target.disk)) return;
			} catch {
				// Unreadable now: render() reports it.
			}
		}
		if (this.dirty) {
			new Notice(`${file.name} changed on disk. Saving will ask before overwriting it.`);
			return;
		}
		void this.render();
	}

	private clear(): void {
		this.editor?.destroy();
		this.editor = null;
		this.edit = null;
		this.saved = null;
		this.dirty = false;
		this.dirtyEl = null;
		this.sizeEl = null;
		this.encodingDropdown = null;
		this.contentEl.empty();
		this.updateEditUi();
	}

	/** (Re)reads the file and rebuilds the view. Never throws: failures end in plain text or a message. */
	async render(): Promise<void> {
		const file = this.file;
		if (!file) return;
		// Never throw away unsaved edits; settings changes apply on the next render.
		if (this.dirty) {
			this.updateEditUi();
			return;
		}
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
		this.updateEditUi();
	}

	private languageOf(file: TFile): string {
		return this.plugin.settings.extensions[file.extension] ?? PLAIN;
	}

	private renderBuffer(file: TFile, buffer: ArrayBuffer, scrollTop: number): void {
		const settings = this.plugin.settings;
		this.langId = this.languageOf(file);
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
		const totalLines = truncated ? countLines(text) : 0;
		if (truncated) {
			const cut = text.lastIndexOf("\n", limit);
			text = text.slice(0, cut > 0 ? cut : limit);
		}

		if (settings.allowEditing) {
			this.edit = truncated ? "only part of the file is shown; click Show all first." : prepareEdit(buffer, decoded.text, decoded.encoding);
		}
		if (!this.target) this.editing = false;

		this.renderBar(this.langId, decoded.encoding, buffer.byteLength);

		if (decoded.note) this.notice(decoded.note);
		if (truncated) {
			const el = this.notice(
				`Large file: showing the first ${countLines(text).toLocaleString()} of ${totalLines.toLocaleString()} lines.`,
			);
			el.createEl("button", { text: "Show all" }, (button) => {
				button.onClickEvent(() => {
					this.showAll = true;
					void this.render();
				});
			});
		}

		const highlightFailed = (err: unknown): HTMLElement =>
			this.notice(`Highlighting for ${languageLabel(this.langId)} failed (${errorMessage(err)}); showing plain text.`);
		let language: Extension | null = null;
		try {
			language = loadLanguage(this.langId);
		} catch (err) {
			highlightFailed(err);
		}

		const host = this.contentEl.createDiv({ cls: "code-reader-editor" });
		const create = (lang: Extension | null): EditorView =>
			new EditorView({
				parent: host,
				state: buildState({
					doc: text,
					language: lang,
					// Plain text gets indentation folding too; the name-based colouring finds nothing there.
					stream: lang === null || isStreamLanguage(this.langId),
					wrap: this.wrap,
					wrapCompartment: this.wrapCompartment,
					editing: this.editing,
					editCompartment: this.editCompartment,
					onDocChanged: () => this.onDocChanged(),
				}),
			});
		try {
			this.editor = create(language);
		} catch (err) {
			if (language === null) throw err;
			// The language support itself failed: keep the editor, drop the highlighting.
			host.empty();
			host.before(highlightFailed(err));
			this.editor = create(null);
		}
		this.saved = this.editor.state.doc;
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
		// Re-decoding would replace the text being edited.
		dropdown.setDisabled(this.editing);
		this.encodingDropdown = dropdown;

		this.sizeEl = bar.createSpan({ cls: "code-reader-bar-item", text: formatSize(size) });
		this.dirtyEl = bar.createSpan({ cls: "code-reader-bar-item code-reader-unsaved", text: "Unsaved changes" });
		this.dirtyEl.toggle(false);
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
