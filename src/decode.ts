/** Encodings offered for manual switching and as the fallback. All are WHATWG labels that
 *  TextDecoder supports in Electron and the Android/iOS WebViews. */
export const ENCODINGS: Record<string, string> = {
	"utf-8": "UTF-8",
	"utf-16le": "UTF-16 LE",
	"utf-16be": "UTF-16 BE",
	"windows-1251": "Windows-1251 (Cyrillic)",
	"windows-1252": "Windows-1252 (Western)",
	"windows-1250": "Windows-1250 (Central European)",
	"koi8-u": "KOI8-U",
	"koi8-r": "KOI8-R",
	ibm866: "CP866 (DOS Cyrillic)",
	"iso-8859-1": "ISO-8859-1",
	"iso-8859-2": "ISO-8859-2",
	"iso-8859-5": "ISO-8859-5",
	gbk: "GBK",
	shift_jis: "Shift_JIS",
	"euc-kr": "EUC-KR",
};

const BINARY_PROBE_BYTES = 8192;

export type DecodeResult =
	| { kind: "binary" }
	| {
			kind: "text";
			text: string;
			encoding: string;
			/** Why the encoding differs from what was asked for, if it does. */
			note: string | null;
	  };

export function bomEncoding(bytes: Uint8Array): string | null {
	if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return "utf-8";
	if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return "utf-16le";
	if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return "utf-16be";
	return null;
}

function looksBinary(bytes: Uint8Array): boolean {
	const end = Math.min(bytes.length, BINARY_PROBE_BYTES);
	for (let i = 0; i < end; i++) if (bytes[i] === 0) return true;
	return false;
}

/** Decodes leniently; an unsupported label falls back to UTF-8 instead of throwing. */
function decodeLoose(bytes: Uint8Array, encoding: string): { text: string; encoding: string } {
	try {
		// The decoder strips a BOM that matches its own encoding.
		return { text: new TextDecoder(encoding).decode(bytes), encoding };
	} catch {
		return { text: new TextDecoder("utf-8").decode(bytes), encoding: "utf-8" };
	}
}

/**
 * Turns file bytes into text.
 * - `forced`: an encoding the user picked for this file; used as is.
 * - otherwise: BOM → that encoding; NUL bytes near the start → binary; strict UTF-8;
 *   if that fails, `fallback`.
 */
export function decodeBytes(buffer: ArrayBuffer, fallback: string, forced: string | null): DecodeResult {
	const bytes = new Uint8Array(buffer);
	if (forced) {
		const r = decodeLoose(bytes, forced);
		return { kind: "text", ...r, note: r.encoding === forced ? null : `${forced} is not supported here; shown as UTF-8.` };
	}

	const bom = bomEncoding(bytes);
	if (bom) return { kind: "text", ...decodeLoose(bytes, bom), note: null };

	// UTF-16 without a BOM is also full of NULs; treating it as binary is the safe default.
	if (looksBinary(bytes)) return { kind: "binary" };

	try {
		return { kind: "text", text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "utf-8", note: null };
	} catch {
		const r = decodeLoose(bytes, fallback);
		return { kind: "text", ...r, note: `Not valid UTF-8; shown as ${ENCODINGS[r.encoding] ?? r.encoding}.` };
	}
}

/** Lines as the editor counts them: CRLF, LF and CR each end one. */
export function countLines(text: string): number {
	let n = 1;
	for (let i = 0; i < text.length; i++) {
		const c = text.charCodeAt(i);
		if (c === 10 || (c === 13 && text.charCodeAt(i + 1) !== 10)) n++;
	}
	return n;
}

/** The beginning of a text longer than `limit` characters: whole lines, or up to the limit if none with text fits. */
export function cutAtLine(text: string, limit: number): string {
	let cut = Math.max(text.lastIndexOf("\n", limit), text.lastIndexOf("\r", limit));
	// Both characters of a CRLF go.
	if (text[cut] === "\n" && text[cut - 1] === "\r") cut--;
	return text.slice(0, cut > 0 ? cut : limit);
}
