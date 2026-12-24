import { Platform, Plugin } from "obsidian";
import { ENCODINGS } from "./decode";
import { CodeReaderSettingTab, type CodeReaderSettings, DEFAULT_SETTINGS, normalizeExtension, type RegistrationStatus } from "./settings";
import { CodeView, errorMessage, VIEW_TYPE } from "./view";

export default class CodeReaderPlugin extends Plugin {
	settings: CodeReaderSettings = DEFAULT_SETTINGS;
	private status = new Map<string, RegistrationStatus>();

	async onload(): Promise<void> {
		await this.loadSettings();

		this.registerView(VIEW_TYPE, (leaf) => new CodeView(leaf, this));
		for (const ext of Object.keys(this.settings.extensions)) this.registerExtension(ext);

		// Quitting does not unload the views, so they cannot save by themselves.
		this.registerEvent(
			this.app.workspace.on("quit", (tasks) => {
				const unsaved = this.unsavedViews();
				if (unsaved.length) tasks.addPromise(this.saveBeforeQuit(unsaved));
			}),
		);
		// A phone or tablet may end an app in the background without a quit event.
		this.registerDomEvent(document, "visibilitychange", () => {
			if (Platform.isMobile && document.visibilityState === "hidden") void this.saveInBackground(this.unsavedViews());
		});

		this.addSettingTab(new CodeReaderSettingTab(this.app, this));

		this.addViewCommand("toggle-line-wrap", "Toggle line wrap", (view) => view.toggleWrap());
		this.addViewCommand("find-in-file", "Find in file", (view) => view.openSearch());
		this.addViewCommand("toggle-editing", "Toggle editing", (view) => void view.toggleEditing(), (view) => view.editAvailable());
		this.addViewCommand("save-changes", "Save changes", (view) => void view.save(), (view) => view.isEditing());
	}

	/** A command available only while a code view is active (and, if given, `available` holds for it). */
	private addViewCommand(id: string, name: string, run: (view: CodeView) => void, available?: (view: CodeView) => boolean): void {
		this.addCommand({
			id,
			name,
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CodeView);
				if (!view || (available && !available(view))) return false;
				if (!checking) run(view);
				return true;
			},
		});
	}

	/**
	 * Registers one extension on the viewer. One that core or another plugin already owns
	 * makes Obsidian throw; that is recorded for the settings tab, never rethrown.
	 */
	registerExtension(ext: string): void {
		if (this.status.get(ext)?.state === "registered") return;
		try {
			this.registerExtensions([ext], VIEW_TYPE);
			this.status.set(ext, { state: "registered" });
		} catch (err) {
			this.status.set(ext, { state: "taken", reason: `already handled by Obsidian or another plugin (${errorMessage(err)}).` });
		}
	}

	registrationStatus(ext: string): RegistrationStatus {
		return this.status.get(ext) ?? { state: "taken", reason: "not registered yet." };
	}

	private unsavedViews(): CodeView[] {
		return this.app.workspace.getLeavesOfType(VIEW_TYPE).flatMap(({ view }) => (view instanceof CodeView && view.isDirty() ? [view] : []));
	}

	/** One after another, for the same reason as on quitting. */
	private async saveInBackground(views: CodeView[]): Promise<void> {
		for (const view of views) await view.saveInBackground();
	}

	/** One after another, so that two tabs with the same file see each other's save as a conflict. */
	private async saveBeforeQuit(views: CodeView[]): Promise<void> {
		// One that fails must not keep the others from saving.
		for (const view of views) await view.saveBeforeQuit().catch(() => undefined);
	}

	/** Re-renders every open viewer, e.g. after the language or encoding settings change. */
	reloadViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
			if (leaf.view instanceof CodeView) void leaf.view.render();
		}
	}

	async loadSettings(): Promise<void> {
		// Untrusted shape: every field is checked below.
		const saved = (await this.loadData()) as Partial<CodeReaderSettings> | null;
		this.settings = { ...DEFAULT_SETTINGS, ...saved };
		// Drop anything in saved data that is not a usable extension key.
		const extensions: Record<string, string> = {};
		for (const [raw, lang] of Object.entries(this.settings.extensions ?? {})) {
			const ext = normalizeExtension(raw);
			if (ext && ext !== "md" && typeof lang === "string") extensions[ext] = lang;
		}
		this.settings.extensions = extensions;
		const { sizeLimitKb, fallbackEncoding, allowEditing } = this.settings;
		if (typeof allowEditing !== "boolean") this.settings.allowEditing = DEFAULT_SETTINGS.allowEditing;
		if (typeof sizeLimitKb !== "number" || !Number.isFinite(sizeLimitKb) || sizeLimitKb <= 0) {
			this.settings.sizeLimitKb = DEFAULT_SETTINGS.sizeLimitKb;
		}
		if (typeof fallbackEncoding !== "string" || !(fallbackEncoding in ENCODINGS)) {
			this.settings.fallbackEncoding = DEFAULT_SETTINGS.fallbackEncoding;
		}
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}
