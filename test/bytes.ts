/** A file's bytes, as the vault gives them. */
export function file(...parts: (string | number[])[]): ArrayBuffer {
	const bytes = parts.flatMap((part) => (typeof part === "string" ? [...new TextEncoder().encode(part)] : part));
	return new Uint8Array(bytes).buffer;
}

export const BOM_UTF8 = [0xef, 0xbb, 0xbf];
export const BOM_UTF16LE = [0xff, 0xfe];
export const BOM_UTF16BE = [0xfe, 0xff];

/** "Ключ" in Windows-1251: not valid UTF-8. */
export const KEY_CP1251 = [0xca, 0xeb, 0xfe, 0xf7];
