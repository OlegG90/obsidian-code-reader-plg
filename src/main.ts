import { Plugin } from "obsidian";
import { ENCODINGS } from "./decode";
import { CodeReaderSettingTab, type CodeReaderSettings, DEFAULT_SETTINGS, normalizeExtension, type RegistrationStatus } from "./settings";
import { CodeView, VIEW_TYPE } from "./view";

export default class CodeReaderPlugin extends Plugin {
	settings: CodeReaderSettings = DEFAULT_SETTINGS;
	private status = new Map<string, RegistrationStatus>();

	async onload(): Promise<void> {
		await this.loadSettings();

		this.registerView(VIEW_TYPE, (leaf) => new CodeView(leaf, this));
		for (const ext of Object.keys(this.settings.extensions)) this.registerExtension(ext);

		this.addSettingTab(new CodeReaderSettingTab(this.app, this));

		this.addCommand({
			id: "toggle-line-wrap",
			name: "Toggle line wrap",
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CodeView);
				if (!view) return false;
				if (!checking) view.toggleWrap();
				return true;
			},
		});
		this.addCommand({
			id: "find-in-file",
			name: "Find in file",
			checkCallback: (checking) => {
				const view = this.app.workspace.getActiveViewOfType(CodeView);
				if (!view) return false;
				if (!checking) view.openSearch();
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
			const detail = err instanceof Error ? err.message : String(err);
			this.status.set(ext, { state: "taken", reason: `already handled by Obsidian or another plugin (${detail}).` });
		}
	}

	registrationStatus(ext: string): RegistrationStatus {
		return this.status.get(ext) ?? { state: "taken", reason: "not registered yet." };
	}

	/** Re-renders every open viewer, e.g. after the language or encoding settings change. */
	reloadViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
			if (leaf.view instanceof CodeView) void leaf.view.render();
		}
	}

	async loadSettings(): Promise<void> {
		const saved: Partial<CodeReaderSettings> | null = await this.loadData();
		this.settings = { ...DEFAULT_SETTINGS, ...saved };
		// Drop anything in saved data that is not a usable extension key.
		const extensions: Record<string, string> = {};
		for (const [raw, lang] of Object.entries(this.settings.extensions ?? {})) {
			const ext = normalizeExtension(raw);
			if (ext && ext !== "md" && typeof lang === "string") extensions[ext] = lang;
		}
		this.settings.extensions = extensions;
		const { sizeLimitKb, fallbackEncoding } = this.settings;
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
