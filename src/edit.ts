import { type App, Modal, Setting } from "obsidian";
import type { Text } from "@codemirror/state";
import { bomEncoding } from "./decode";

export type LineSeparator = "\n" | "\r\n" | "\r";

/** What a save needs to write the edited text back without touching anything else. */
export interface EditTarget {
	/** The file started with a UTF-8 byte order mark. */
	bom: boolean;
	/** The file's one line separator; CodeMirror normalises them to "\n" while editing. */
	eol: LineSeparator;
	/** The file's bytes as last read or written by this view; a difference means someone else changed it. */
	disk: ArrayBuffer;
}

const UTF8_BOM = "\uFEFF";

/** The text's line separator; "\n" if it has no line breaks, null if it mixes several. */
export function detectLineSeparator(text: string): LineSeparator | null {
	let found: LineSeparator | null = null;
	const breaks = /\r\n|\r|\n/g;
	for (let m = breaks.exec(text); m; m = breaks.exec(text)) {
		const sep: LineSeparator = m[0] === "\r\n" ? "\r\n" : m[0] === "\r" ? "\r" : "\n";
		if (found === null) found = sep;
		else if (found !== sep) return null;
	}
	return found ?? "\n";
}

export function encodeUtf8(text: string, bom: boolean): ArrayBuffer {
	const bytes = new TextEncoder().encode(bom ? UTF8_BOM + text : text);
	// Copied into a buffer of its own: TextEncoder's result is typed as possibly shared.
	const buffer = new ArrayBuffer(bytes.length);
	new Uint8Array(buffer).set(bytes);
	return buffer;
}

/** The bytes a save writes: the edited text with the file's own line separator and byte order mark. */
export function encodeDoc(doc: Text, target: EditTarget): ArrayBuffer {
	return encodeUtf8(doc.sliceString(0, doc.length, target.eol), target.bom);
}

/** A free path beside the file for edits that cannot go into it: "a.yaml" → "a (unsaved edits).yaml". */
export function unsavedCopyPath(path: string, taken: (path: string) => boolean): string {
	const [, stem = path, ext = ""] = /^(.*?)(\.[^./]*)?$/.exec(path) ?? [];
	for (let n = 1; ; n++) {
		const copy = `${stem} (unsaved edits${n > 1 ? ` ${n}` : ""})${ext}`;
		if (!taken(copy)) return copy;
	}
}

export function sameBytes(a: ArrayBuffer, b: ArrayBuffer): boolean {
	if (a.byteLength !== b.byteLength) return false;
	const x = new Uint8Array(a);
	const y = new Uint8Array(b);
	for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
	return true;
}

/**
 * Checks that a decoded file can be saved back byte for byte: it must be UTF-8 that re-encodes
 * to exactly the bytes on disk, with a single kind of line separator. Returns what a save needs,
 * or the reason editing is not offered.
 */
export function prepareEdit(buffer: ArrayBuffer, text: string, encoding: string): EditTarget | string {
	// Writing other encodings back without loss is a separate decision; until then they stay read-only.
	if (encoding !== "utf-8") return "only UTF-8 files can be edited.";
	const bom = bomEncoding(new Uint8Array(buffer)) === "utf-8";
	if (!sameBytes(encodeUtf8(text, bom), buffer)) return "the file is not valid UTF-8, so saving it could change it.";
	const eol = detectLineSeparator(text);
	if (eol === null) return "the file mixes line endings, so saving it could change them.";
	return { bom, eol, disk: buffer };
}

export type ConflictChoice = "overwrite" | "discard" | "cancel";

/**
 * Asks what to do when the file changed on disk while it was being edited. `closing`: the tab is
 * going away, so there is no "keep editing"; dismissing the dialog discards the edits.
 */
export function askConflict(app: App, fileName: string, closing: boolean): Promise<ConflictChoice> {
	return new Promise((resolve) => new ConflictModal(app, fileName, closing, resolve).open());
}

class ConflictModal extends Modal {
	private choice: ConflictChoice = "cancel";

	constructor(
		app: App,
		private fileName: string,
		private closing: boolean,
		private done: (choice: ConflictChoice) => void,
	) {
		super(app);
	}

	onOpen(): void {
		this.setTitle("File changed on disk");
		this.contentEl.createEl("p", { text: `${this.fileName} was changed outside this tab after you started editing it.` });
		if (this.closing) this.contentEl.createEl("p", { text: "The tab is closing: overwrite the file with your changes, or discard them." });
		const buttons = new Setting(this.contentEl);
		if (!this.closing) buttons.addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()));
		buttons
			.addButton((button) => button.setButtonText("Discard my changes").setDestructive().onClick(() => this.pick("discard")))
			.addButton((button) => button.setButtonText("Overwrite").setCta().onClick(() => this.pick("overwrite")));
	}

	private pick(choice: ConflictChoice): void {
		this.choice = choice;
		this.close();
	}

	onClose(): void {
		this.contentEl.empty();
		this.done(this.choice);
	}
}
