import { type App, debounce, PluginSettingTab, Setting } from "obsidian";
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
}

export const DEFAULT_SETTINGS: CodeReaderSettings = {
	extensions: { ...DEFAULT_EXTENSIONS },
	wrapLines: false,
	fallbackEncoding: "windows-1251",
	sizeLimitKb: 1024,
};

export type RegistrationStatus = { state: "registered" } | { state: "taken"; reason: string };

/** Lowercase, without a leading dot; null if it cannot be a file extension. */
export function normalizeExtension(raw: string): string | null {
	const ext = raw.trim().toLowerCase().replace(/^\.+/, "");
	if (!ext || !/^[a-z0-9_+-]+$/.test(ext)) return null;
	return ext;
}

export class CodeReaderSettingTab extends PluginSettingTab {
	constructor(
		app: App,
		private plugin: CodeReaderPlugin,
	) {
		super(app, plugin);
	}

	display(): void {
		const { containerEl } = this;
		const { settings } = this.plugin;
		containerEl.empty();

		new Setting(containerEl).setName("Viewer").setHeading();

		new Setting(containerEl)
			.setName("Wrap long lines")
			.setDesc("Default for newly opened files. Each open file can switch it from its menu.")
			.addToggle((toggle) =>
				toggle.setValue(settings.wrapLines).onChange(async (value) => {
					settings.wrapLines = value;
					await this.plugin.saveSettings();
				}),
			);

		new Setting(containerEl)
			.setName("Fallback encoding")
			.setDesc("Used when a file is not valid UTF-8 and has no byte order mark.")
			.addDropdown((dropdown) =>
				dropdown
					.addOptions(ENCODINGS)
					.setValue(settings.fallbackEncoding)
					.onChange(async (value) => {
						settings.fallbackEncoding = value;
						await this.plugin.saveSettings();
						this.plugin.reloadViews();
					}),
			);

		new Setting(containerEl)
			.setName("Size limit (KB)")
			.setDesc("Larger files show only their beginning, with a button to show the rest.")
			.addText((text) => {
				text.inputEl.type = "number";
				// Typing "2048" should re-render open files once, not after every digit.
				const reloadSoon = debounce(() => this.plugin.reloadViews(), 600, true);
				text.setValue(String(settings.sizeLimitKb)).onChange(async (value) => {
					const kb = Number(value);
					if (!Number.isFinite(kb) || kb <= 0) return;
					settings.sizeLimitKb = Math.round(kb);
					await this.plugin.saveSettings();
					reloadSoon();
				});
			});

		new Setting(containerEl)
			.setName("File extensions")
			.setDesc(
				"Each extension opens in this viewer with the chosen language. An extension Obsidian or another plugin already handles is skipped and marked here. Removing an extension takes effect after the plugin is reloaded.",
			)
			.setHeading();

		const languages = languageOptions();
		for (const ext of Object.keys(settings.extensions).sort()) {
			const status = this.plugin.registrationStatus(ext);
			const row = new Setting(containerEl).setName(`.${ext}`).setDesc(statusText(status));
			if (status.state === "taken") row.descEl.addClass("code-reader-status-taken");
			row
				.addDropdown((dropdown) =>
					dropdown
						.addOptions(languages)
						.setValue(settings.extensions[ext])
						.onChange(async (value) => {
							settings.extensions[ext] = value;
							await this.plugin.saveSettings();
							this.plugin.reloadViews();
						}),
				)
				.addExtraButton((button) =>
					button
						.setIcon("trash")
						.setTooltip("Remove")
						.onClick(async () => {
							delete settings.extensions[ext];
							await this.plugin.saveSettings();
							this.display();
						}),
				);
		}

		let draft = "";
		const addRow = new Setting(containerEl).setName("Add extension");
		addRow
			.addText((text) =>
				text.setPlaceholder("rs").onChange((value) => {
					draft = value;
				}),
			)
			.addButton((button) =>
				button.setButtonText("Add").onClick(async () => {
					const ext = normalizeExtension(draft);
					if (!ext) {
						addRow.setDesc("Enter an extension such as rs or log, without spaces or dots.");
						return;
					}
					if (ext === "md" || ext in settings.extensions) {
						addRow.setDesc(`.${ext} is already handled.`);
						return;
					}
					settings.extensions[ext] = PLAIN;
					await this.plugin.saveSettings();
					this.plugin.registerExtension(ext);
					this.display();
				}),
			);
	}
}

function statusText(status: RegistrationStatus): string {
	return status.state === "registered" ? "Opens in this viewer." : `Not registered: ${status.reason}`;
}
