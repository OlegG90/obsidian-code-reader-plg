import { type App, debounce, Modal, PluginSettingTab, Setting, type SettingDefinitionItem } from "obsidian";
import { ENCODINGS } from "./decode";
import { DEFAULT_EXTENSIONS, languageOptions, PLAIN } from "./languages";
import type CodeReaderPlugin from "./main";

export interface CodeReaderSettings {
	/** Extension (lowercase, no dot) → language id. */
	extensions: Record<string, string>;
	wrapLines: boolean;
	fallbackEncoding: string;
	/** Files larger than this show only their head until "Show all" is clicked. */
	sizeLimitKb: number;
	/** Shows an Edit button in the viewer; files still open read-only. */
	allowEditing: boolean;
}

export const DEFAULT_SETTINGS: CodeReaderSettings = {
	extensions: { ...DEFAULT_EXTENSIONS },
	wrapLines: false,
	fallbackEncoding: "windows-1251",
	sizeLimitKb: 1024,
	allowEditing: false,
};

export type RegistrationStatus = { state: "registered" } | { state: "taken"; reason: string };

/** Lowercase, without a leading dot; null if it cannot be a file extension. */
export function normalizeExtension(raw: string): string | null {
	const ext = raw.trim().toLowerCase().replace(/^\.+/, "");
	if (!ext || !/^[a-z0-9_+-]+$/.test(ext)) return null;
	return ext;
}

/** Control keys: the plain settings, plus `ext:<extension>` for each extension's language. */
const EXT_KEY = "ext:";

export class CodeReaderSettingTab extends PluginSettingTab {
	// Typing "2048" should re-render open files once, not after every digit.
	private readonly reloadSoon = debounce(() => this.plugin.reloadViews(), 600, true);

	constructor(
		app: App,
		private plugin: CodeReaderPlugin,
	) {
		super(app, plugin);
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		const languages = languageOptions();
		const extensions = Object.keys(this.plugin.settings.extensions).sort();
		return [
			{
				type: "group",
				heading: "Viewer",
				items: [
					{
						name: "Wrap long lines",
						desc: "Default for newly opened files. Each open file can switch it from its menu.",
						control: { type: "toggle", key: "wrapLines" },
					},
					{
						name: "Fallback encoding",
						desc: "Used when a file is not valid UTF-8 and has no byte order mark.",
						control: { type: "dropdown", key: "fallbackEncoding", options: ENCODINGS },
					},
					{
						name: "Size limit (KB)",
						desc: "Larger files show only their beginning, with a button to show the rest.",
						control: {
							type: "number",
							key: "sizeLimitKb",
							min: 1,
							step: 1,
							placeholder: String(DEFAULT_SETTINGS.sizeLimitKb),
							validate: (kb) => (Number.isInteger(kb) && kb > 0 ? undefined : "Enter a whole number of kilobytes, 1 or more."),
						},
					},
				],
			},
			{
				type: "group",
				heading: "Editing",
				items: [
					{
						name: "Allow editing",
						desc: "Adds an Edit button to the viewer. Files still open read-only until you click it. Only UTF-8 files shown in full can be edited; Ctrl/Cmd+S or Done saves.",
						control: { type: "toggle", key: "allowEditing" },
					},
				],
			},
			{
				type: "list",
				heading: "File extensions",
				emptyState: "No extensions. Add one to open its files in this viewer.",
				items: extensions.map((ext) => ({
					name: `.${ext}`,
					desc: statusFragment(this.plugin.registrationStatus(ext)),
					control: { type: "dropdown", key: `${EXT_KEY}${ext}`, options: languages },
				})),
				onDelete: (index) => void this.removeExtension(extensions[index]),
				addItem: { name: "Add extension", action: () => new AddExtensionModal(this.app, (raw) => this.addExtension(raw)).open() },
			},
			{
				name: "About extensions",
				desc: "An extension Obsidian or another plugin already handles is skipped and marked in the list. Removing an extension takes effect after the plugin is reloaded.",
				searchable: false,
			},
		];
	}

	getControlValue(key: string): unknown {
		const { settings } = this.plugin;
		if (key.startsWith(EXT_KEY)) return settings.extensions[key.slice(EXT_KEY.length)];
		return settings[key as keyof Omit<CodeReaderSettings, "extensions">];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		const { settings } = this.plugin;
		if (key.startsWith(EXT_KEY)) {
			settings.extensions[key.slice(EXT_KEY.length)] = String(value);
		} else {
			Object.assign(settings, { [key]: value });
		}
		await this.plugin.saveSettings();
		if (key === "sizeLimitKb") this.reloadSoon();
		else if (key !== "wrapLines") this.plugin.reloadViews();
	}

	private async removeExtension(ext: string | undefined): Promise<void> {
		if (ext === undefined) return;
		delete this.plugin.settings.extensions[ext];
		await this.plugin.saveSettings();
		this.update();
	}

	/** Returns an error message for the modal, or undefined once the extension is added. */
	private async addExtension(raw: string): Promise<string | undefined> {
		const ext = normalizeExtension(raw);
		if (!ext) return "Enter an extension such as rs or log, without spaces or dots.";
		if (ext === "md" || ext in this.plugin.settings.extensions) return `.${ext} is already handled.`;
		this.plugin.settings.extensions[ext] = PLAIN;
		await this.plugin.saveSettings();
		this.plugin.registerExtension(ext);
		this.update();
		return undefined;
	}
}

/** Asks for one extension; stays open and shows the reason while `submit` rejects it. */
class AddExtensionModal extends Modal {
	constructor(
		app: App,
		private submit: (raw: string) => Promise<string | undefined>,
	) {
		super(app);
	}

	onOpen(): void {
		this.setTitle("Add extension");
		let draft = "";
		const row = new Setting(this.contentEl).setName("Extension").setDesc("Its files open in this viewer as plain text; pick a language in the list afterwards.");
		const trySubmit = async (): Promise<void> => {
			const error = await this.submit(draft);
			if (error) row.setDesc(error);
			else this.close();
		};
		row.addText((text) => {
			text.setPlaceholder("rs").onChange((value) => {
				draft = value;
			});
			text.inputEl.addEventListener("keydown", (event) => {
				if (event.key === "Enter") void trySubmit();
			});
			window.setTimeout(() => text.inputEl.focus(), 0);
		});
		new Setting(this.contentEl).addButton((button) => button.setButtonText("Add").setCta().onClick(() => void trySubmit()));
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

function statusFragment(status: RegistrationStatus): DocumentFragment {
	const text = status.state === "registered" ? "Opens in this viewer." : `Not registered: ${status.reason}`;
	return createFragment((frag) => {
		frag.createSpan({ text, cls: status.state === "taken" ? "code-reader-status-taken" : undefined });
	});
}
