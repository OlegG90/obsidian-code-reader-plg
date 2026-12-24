import { Text } from "@codemirror/state";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { bomEncoding, countLines, cutAtLine, decodeBytes, ENCODINGS } from "../src/decode";
import { BOM_UTF16BE, BOM_UTF16LE, BOM_UTF8, file, KEY_CP1251 } from "./bytes";

const auto = (buffer: ArrayBuffer, fallback = "windows-1251") => decodeBytes(buffer, fallback, null);

test("UTF-8 is read as it is, without a note", () => {
	assert.deepEqual(auto(file("ключ = 1\n")), { kind: "text", text: "ключ = 1\n", encoding: "utf-8", note: null });
	assert.deepEqual(auto(file()), { kind: "text", text: "", encoding: "utf-8", note: null });
});

test("a byte order mark names the encoding and is not part of the text", () => {
	const text = (buffer: ArrayBuffer, encoding: string) =>
		assert.deepEqual(auto(buffer), { kind: "text", text: "aї", encoding, note: null });
	text(file(BOM_UTF8, "aї"), "utf-8");
	text(file(BOM_UTF16LE, [0x61, 0x00, 0x57, 0x04]), "utf-16le");
	text(file(BOM_UTF16BE, [0x00, 0x61, 0x04, 0x57]), "utf-16be");
	assert.equal(bomEncoding(new Uint8Array([0xef, 0xbb])), null);
	assert.equal(bomEncoding(new Uint8Array()), null);
});

test("a file that is not UTF-8 is shown in the fallback encoding, with a note", () => {
	const result = auto(file(KEY_CP1251, "=1"));
	assert.deepEqual(result, { kind: "text", text: "Ключ=1", encoding: "windows-1251", note: "Not valid UTF-8; shown as Windows-1251 (Cyrillic)." });
});

test("NUL bytes near the start mean a binary file, UTF-16 without a mark included", () => {
	assert.deepEqual(auto(file("PK", [0, 1])), { kind: "binary" });
	assert.deepEqual(auto(file([0x61, 0x00, 0x62, 0x00])), { kind: "binary" });
	assert.equal(auto(file("a".repeat(8191), [0])).kind, "binary");
	assert.equal(auto(file("a".repeat(8192), [0])).kind, "text");
});

test("an encoding the user picked wins over the mark and the binary check", () => {
	assert.deepEqual(decodeBytes(file([0x61, 0x00]), "utf-8", "utf-16le"), { kind: "text", text: "a", encoding: "utf-16le", note: null });
	assert.deepEqual(decodeBytes(file(KEY_CP1251), "utf-8", "windows-1251"), { kind: "text", text: "Ключ", encoding: "windows-1251", note: null });
	const marked = decodeBytes(file(BOM_UTF8, "a"), "utf-8", "windows-1251");
	assert.equal(marked.kind === "text" && marked.text, "п»їa");
});

test("an encoding that does not exist falls back to UTF-8 instead of failing", () => {
	assert.deepEqual(decodeBytes(file("a"), "utf-8", "no-such"), { kind: "text", text: "a", encoding: "utf-8", note: "no-such is not supported here; shown as UTF-8." });
	assert.equal(auto(file(KEY_CP1251), "no-such").kind, "text");
});

test("every encoding on offer is one that TextDecoder knows", () => {
	for (const label of Object.keys(ENCODINGS)) assert.doesNotThrow(() => new TextDecoder(label), label);
});

test("lines are counted as the editor counts them, whatever ends them", () => {
	for (const text of ["", "a", "a\n", "a\nb", "a\r\nb\r\n", "a\rb\r", "\r\r\n\n", "a\n\rb"]) {
		assert.equal(countLines(text), Text.of(text.split(/\r\n?|\n/)).lines, JSON.stringify(text));
	}
});

test("a long text is cut after its last whole line", () => {
	for (const eol of ["\n", "\r\n", "\r"]) {
		const text = ["one", "two", "three"].join(eol);
		const two = `one${eol}two`;
		// From the limit just at the line break to the one inside the third line.
		for (let limit = two.length; limit < text.length; limit++) assert.equal(cutAtLine(text, limit), two, `${JSON.stringify(eol)} ${limit}`);
	}
	assert.equal(cutAtLine("a\nb\rcdef", 5), "a\nb");
	// No whole line with text in it fits: cut at the limit.
	assert.equal(cutAtLine("abcdef\n", 3), "abc");
	assert.equal(cutAtLine("\r\nabcdef", 4), "\r\nab");
	assert.equal(cutAtLine("\nabcdef", 3), "\nab");
});
