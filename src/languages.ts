import type { Extension } from "@codemirror/state";
import { StreamLanguage, type StreamParser } from "@codemirror/language";
import { cpp } from "@codemirror/lang-cpp";
import { css } from "@codemirror/lang-css";
import { html } from "@codemirror/lang-html";
import { java } from "@codemirror/lang-java";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { python } from "@codemirror/lang-python";
import { xml } from "@codemirror/lang-xml";
import { yaml } from "@codemirror/lang-yaml";
import { powerShell } from "@codemirror/legacy-modes/mode/powershell";
import { properties } from "@codemirror/legacy-modes/mode/properties";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { toml } from "@codemirror/legacy-modes/mode/toml";

/** Language id meaning "no highlighting": monospaced plain text. */
export const PLAIN = "plain";

interface LanguageDef {
	label: string;
	/** Builds the CodeMirror support. Called on first open of the language, then cached. */
	load: () => Extension;
	/** Stream (legacy) modes: fold by indentation and colour by node name (see editor.ts). */
	stream?: boolean;
}

function streamDef(label: string, parser: StreamParser<unknown>): LanguageDef {
	return { label, load: () => StreamLanguage.define(parser), stream: true };
}

const LANGUAGES: Record<string, LanguageDef> = {
	cpp: { label: "C / C++", load: () => cpp() },
	css: { label: "CSS", load: () => css() },
	html: { label: "HTML", load: () => html() },
	ini: streamDef("INI / properties", properties),
	java: { label: "Java", load: () => java() },
	javascript: { label: "JavaScript", load: () => javascript({ jsx: true }) },
	json: { label: "JSON", load: () => json() },
	powershell: streamDef("PowerShell", powerShell),
	python: { label: "Python", load: () => python() },
	shell: streamDef("Shell", shell),
	toml: streamDef("TOML", toml),
	typescript: { label: "TypeScript", load: () => javascript({ typescript: true, jsx: true }) },
	xml: { label: "XML", load: () => xml() },
	yaml: { label: "YAML", load: () => yaml() },
};

/** Default extension → language map; also the extensions registered on first run. */
export const DEFAULT_EXTENSIONS: Record<string, string> = {
	py: "python",
	js: "javascript",
	ts: "typescript",
	json: "json",
	yaml: "yaml",
	yml: "yaml",
	toml: "toml",
	ini: "ini",
	env: "ini",
	xml: "xml",
	html: "html",
	css: "css",
	sh: "shell",
	ps1: "powershell",
	cpp: "cpp",
	java: "java",
};

/** Language choices for the settings dropdown, plain text first. */
export function languageOptions(): Record<string, string> {
	const options: Record<string, string> = { [PLAIN]: "Plain text" };
	for (const id of Object.keys(LANGUAGES).sort()) options[id] = LANGUAGES[id].label;
	return options;
}

export function languageLabel(id: string): string {
	return LANGUAGES[id]?.label ?? "Plain text";
}

export function isStreamLanguage(id: string): boolean {
	return LANGUAGES[id]?.stream === true;
}

const loaded = new Map<string, Extension>();

/** Returns the language support for an id, or null for plain text / unknown ids. May throw. */
export function loadLanguage(id: string): Extension | null {
	const def = LANGUAGES[id];
	if (!def) return null;
	let ext = loaded.get(id);
	if (!ext) {
		ext = def.load();
		loaded.set(id, ext);
	}
	return ext;
}
