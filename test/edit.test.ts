import { EditorState } from "@codemirror/state";
import { strict as assert } from "node:assert";
import { test } from "node:test";
import { decodeBytes } from "../src/decode";
import { detectLineSeparator, encodeDoc, prepareEdit, sameBytes, unsavedCopyPath } from "../src/edit";
import { BOM_UTF16LE, BOM_UTF8, file, KEY_CP1251 } from "./bytes";

/** What the view would do with this file: decode it and ask whether it can be edited. */
function open(buffer: ArrayBuffer, forced: string | null = null, fallback = "windows-1251") {
	const decoded = decodeBytes(buffer, fallback, forced);
	assert.ok(decoded.kind === "text");
	return { text: decoded.text, target: prepareEdit(buffer, decoded.text, decoded.encoding) };
}

/**
 * The bytes a save writes after `insert` replaces the text from `at` to `to`, through CodeMirror as in the view.
 */
function save(buffer: ArrayBuffer, insert = "", at = 0, to = at) {
	const { text, target } = open(buffer);
	assert.ok(typeof target !== "string", String(target));
	const doc = EditorState.create({ doc: text }).update({ changes: { from: at, to, insert } }).state.doc;
	return encodeDoc(doc, target);
}

const same = (actual: ArrayBuffer, expected: ArrayBuffer) => assert.deepEqual(new Uint8Array(actual), new Uint8Array(expected));

test("saving without a change writes the same bytes", () => {
	const files = {
		empty: file(),
		"only a mark": file(BOM_UTF8),
		LF: file("a: 1\nключ: 2\n"),
		CRLF: file("a: 1\r\nключ: 2\r\n"),
		CR: file("a\rb\r"),
		"no last line break": file("a\r\nb"),
		"a mark and CRLF": file(BOM_UTF8, "a\r\nb\r\n"),
		"two marks": file(BOM_UTF8, BOM_UTF8, "a\n"),
		"blank lines": file("\r\n\r\n\r\n"),
		"tabs, trailing spaces, emoji": file("\ta  \n🙂\n"),
		"a NUL after the part that is probed": file("a".repeat(8192), [0], "\n"),
		"line separators that are not line breaks here": file("a\u2028b\u2029c\u0085d\n"),
	};
	for (const [name, buffer] of Object.entries(files)) assert.ok(sameBytes(save(buffer), buffer), name);
});

test("an edit changes only its own bytes", () => {
	same(save(file(BOM_UTF8, "a=1\r\nb=2\r\n"), "ї", 3), file(BOM_UTF8, "a=1ї\r\nb=2\r\n"));
	// A line break typed in the editor becomes the file's own.
	same(save(file("a\r\nb"), "x\ny", 1), file("ax\r\ny\r\nb"));
	same(save(file("a\rb"), "\n", 1), file("a\r\rb"));
	same(save(file("a"), "\n", 1), file("a\n"));
	// In the editor a line break is one character, whatever it is in the file.
	same(save(file("a\r\nb\r\nc"), "", 1, 2), file("ab\r\nc"));
	same(save(file("a\r\nb\r\nc"), "x\n", 0, 4), file("x\r\nc"));
});

test("a file that could not be written back exactly stays read-only", () => {
	const refused = (buffer: ArrayBuffer, reason: RegExp, forced: string | null = null, fallback?: string) => {
		const { target } = open(buffer, forced, fallback);
		assert.ok(typeof target === "string", "editing was offered");
		assert.match(target, reason);
	};
	refused(file("a\r\nb\n"), /mixes line endings/);
	refused(file("a\rb\n"), /mixes line endings/);
	refused(file(KEY_CP1251), /only UTF-8/);
	refused(file(BOM_UTF16LE, [0x61, 0x00]), /only UTF-8/);
	// UTF-8 the user picked for a file that is not: the lost bytes must not be saved.
	refused(file(KEY_CP1251), /not valid UTF-8/, "utf-8");
	refused(file(BOM_UTF8, KEY_CP1251), /not valid UTF-8/);
	// The same when the fallback encoding is not supported and UTF-8 stands in for it.
	refused(file(KEY_CP1251), /not valid UTF-8/, null, "no-such");
});

test("the target keeps the bytes on disk, to notice a change from outside", () => {
	const buffer = file(BOM_UTF8, "a\r\n");
	assert.deepEqual(open(buffer).target, { bom: true, eol: "\r\n", disk: buffer });
});

test("the line separator is the only one in the text", () => {
	assert.equal(detectLineSeparator("a\nb\n"), "\n");
	assert.equal(detectLineSeparator("a\r\nb\r\n"), "\r\n");
	assert.equal(detectLineSeparator("a\rb"), "\r");
	assert.equal(detectLineSeparator("a"), "\n");
	assert.equal(detectLineSeparator("a\n\r\nb"), null);
	assert.equal(detectLineSeparator("a\r\n\rb"), null);
});

test("a copy for unsaved edits stands beside the file and replaces nothing", () => {
	const copy = (path: string, ...taken: string[]) => unsavedCopyPath(path, (p) => taken.includes(p));
	assert.equal(copy("conf.d/a.b.yaml"), "conf.d/a.b (unsaved edits).yaml");
	assert.equal(copy("conf.d/Makefile"), "conf.d/Makefile (unsaved edits)");
	assert.equal(copy("a.yaml", "a (unsaved edits).yaml"), "a (unsaved edits 2).yaml");
	assert.equal(copy("a.yaml", "a (unsaved edits).yaml", "a (unsaved edits 2).yaml"), "a (unsaved edits 3).yaml");
});

test("bytes are compared by length and content", () => {
	assert.ok(sameBytes(file("ab"), file("ab")));
	assert.ok(!sameBytes(file("ab"), file("ac")));
	assert.ok(!sameBytes(file("ab"), file("abc")));
	assert.ok(sameBytes(file(), file()));
});
