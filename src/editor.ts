import { Compartment, countColumn, EditorState, type Extension, RangeSetBuilder } from "@codemirror/state";
import { Decoration, type DecorationSet, EditorView, keymap, lineNumbers, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { bracketMatching, codeFolding, foldGutter, foldKeymap, foldService, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import { search, searchKeymap } from "@codemirror/search";
import { tagHighlighter, tags as t } from "@lezer/highlight";

/** Maps syntax tags to classes; colours live in styles.css on Obsidian's --code-* variables. */
const highlighter = tagHighlighter([
	{ tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword], class: "cr-keyword" },
	{ tag: [t.string, t.special(t.string), t.regexp, t.character, t.escape], class: "cr-string" },
	{ tag: [t.comment, t.lineComment, t.blockComment, t.docComment], class: "cr-comment" },
	{ tag: [t.number, t.bool, t.null, t.atom, t.literal, t.unit], class: "cr-value" },
	{ tag: [t.function(t.variableName), t.function(t.propertyName), t.typeName, t.className, t.namespace, t.macroName], class: "cr-function" },
	{ tag: [t.propertyName, t.attributeName, t.labelName], class: "cr-property" },
	{ tag: [t.tagName, t.angleBracket], class: "cr-tag" },
	{ tag: [t.operator, t.derefOperator, t.compareOperator, t.arithmeticOperator, t.logicOperator], class: "cr-operator" },
	{ tag: [t.punctuation, t.bracket, t.separator], class: "cr-punctuation" },
	{ tag: [t.meta, t.processingInstruction, t.heading, t.strong, t.self], class: "cr-important" },
	{ tag: t.invalid, class: "cr-invalid" },
]);

/**
 * Stream (legacy-mode) languages name their nodes after the token type ("comment", "string",
 * "def"…). Obsidian's own @codemirror/language attaches highlight tags to those nodes from a
 * @lezer/highlight copy plugins cannot reach, so tag-based highlighting leaves them uncoloured.
 * Colouring by node name works whichever version Obsidian ships. Older versions keep the legacy
 * names, newer ones use tag names ("variableName.definition"); both are listed.
 */
const STREAM_CLASSES: Record<string, string> = {
	comment: "cr-comment",
	string: "cr-string",
	"string-2": "cr-string",
	keyword: "cr-keyword",
	number: "cr-value",
	atom: "cr-value",
	bool: "cr-value",
	def: "cr-property",
	definition: "cr-property",
	property: "cr-property",
	propertyName: "cr-property",
	attribute: "cr-property",
	attributeName: "cr-property",
	builtin: "cr-function",
	standard: "cr-function",
	type: "cr-function",
	typeName: "cr-function",
	"variable-2": "cr-tag",
	special: "cr-tag",
	operator: "cr-operator",
	bracket: "cr-punctuation",
	punctuation: "cr-punctuation",
	header: "cr-important",
	heading: "cr-important",
	meta: "cr-important",
	quote: "cr-string",
	error: "cr-invalid",
	invalid: "cr-invalid",
};

const streamMarks = new Map<string, Decoration>();

function streamMark(name: string): Decoration | undefined {
	for (const part of name.split(/[ .]/)) {
		const cls = STREAM_CLASSES[part];
		if (!cls) continue;
		let mark = streamMarks.get(cls);
		if (!mark) streamMarks.set(cls, (mark = Decoration.mark({ class: cls })));
		return mark;
	}
	return undefined;
}

function streamDecorations(view: EditorView): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	const tree = syntaxTree(view.state);
	for (const { from, to } of view.visibleRanges) {
		tree.iterate({
			from,
			to,
			enter: (node) => {
				const mark = streamMark(node.name);
				if (mark && node.to > node.from) builder.add(node.from, node.to, mark);
			},
		});
	}
	return builder.finish();
}

const streamHighlighting = ViewPlugin.fromClass(
	class {
		decorations: DecorationSet;
		constructor(view: EditorView) {
			this.decorations = streamDecorations(view);
		}
		update(update: ViewUpdate): void {
			if (update.docChanged || update.viewportChanged || syntaxTree(update.state) !== syntaxTree(update.startState)) {
				this.decorations = streamDecorations(update.view);
			}
		}
	},
	{ decorations: (plugin) => plugin.decorations },
);

const MAX_INDENT_FOLD_LINES = 5000;

/** Indentation width in columns, or -1 for a blank line. */
function indentOf(text: string, tabSize: number): number {
	const first = text.search(/\S/);
	return first < 0 ? -1 : countColumn(text, tabSize, first);
}

/** Folds a line together with the following lines indented deeper than it. For languages without a syntax tree. */
const indentFolding = foldService.of((state, lineStart) => {
	const doc = state.doc;
	const line = doc.lineAt(lineStart);
	const base = indentOf(line.text, state.tabSize);
	if (base < 0) return null;
	let end = line;
	// Bounded, so one huge indented block cannot make every gutter query walk the whole file.
	const last = Math.min(doc.lines, line.number + MAX_INDENT_FOLD_LINES);
	for (let n = line.number + 1; n <= last; n++) {
		const next = doc.line(n);
		const indent = indentOf(next.text, state.tabSize);
		if (indent < 0) continue;
		if (indent <= base) break;
		end = next;
	}
	return end.number > line.number ? { from: line.to, to: end.to } : null;
});

/** Widest indent (in columns) that gets a hanging indent; styles.css has one rule per column up to it. */
const MAX_HANGING_INDENT = 32;
const leadingWhitespace = Decoration.mark({ class: "cr-lead" });
const hangingIndents = new Map<number, Decoration>();

function hangingIndent(columns: number): Decoration {
	let deco = hangingIndents.get(columns);
	if (!deco) hangingIndents.set(columns, (deco = Decoration.line({ class: `cr-indent-${columns}` })));
	return deco;
}

/**
 * When lines wrap, keeps a wrapped line's continuation under its code instead of at column 0.
 * The leading whitespace is marked `white-space: pre` so the browser cannot break right after
 * it (which would leave the indent alone on an empty visual line), and the line gets a class
 * for its indent width; the hanging-indent CSS applies only inside `.cm-lineWrapping`.
 */
function indentDecorations(view: EditorView): DecorationSet {
	const builder = new RangeSetBuilder<Decoration>();
	const { doc, tabSize } = view.state;
	let lastLine = 0;
	for (const { from, to } of view.visibleRanges) {
		for (let pos = from; pos <= to; ) {
			const line = doc.lineAt(pos);
			pos = line.to + 1;
			if (line.number <= lastLine) continue;
			lastLine = line.number;
			const first = line.text.search(/\S/);
			if (first <= 0) continue;
			const columns = Math.min(countColumn(line.text, tabSize, first), MAX_HANGING_INDENT);
			builder.add(line.from, line.from, hangingIndent(columns));
			builder.add(line.from, line.from + first, leadingWhitespace);
		}
	}
	return builder.finish();
}

const wrappedIndentation = ViewPlugin.fromClass(
	class {
		decorations: DecorationSet;
		constructor(view: EditorView) {
			this.decorations = indentDecorations(view);
		}
		update(update: ViewUpdate): void {
			if (update.docChanged || update.viewportChanged) this.decorations = indentDecorations(update.view);
		}
	},
	{ decorations: (plugin) => plugin.decorations },
);

/** Sentence-case labels for CodeMirror's search panel, in line with Obsidian's UI text. */
const searchPhrases = EditorState.phrases.of({
	Find: "Find",
	next: "Next",
	previous: "Previous",
	all: "Select all",
	"match case": "Match case",
	regexp: "Regex",
	"by word": "Whole word",
	close: "Close",
});

export interface EditorOptions {
	doc: string;
	language: Extension | null;
	/** A stream (legacy-mode) language: fold by indentation, colour by node name. */
	stream: boolean;
	wrap: boolean;
	wrapCompartment: Compartment;
	editing: boolean;
	editCompartment: Compartment;
	onDocChanged: () => void;
}

export function wrapExtension(wrap: boolean): Extension {
	return wrap ? EditorView.lineWrapping : [];
}

/** Read-only, or editable with Tab indenting (Escape, then Tab, still moves focus out). */
export function editExtension(editing: boolean): Extension {
	return [EditorState.readOnly.of(!editing), EditorView.editable.of(editing), editing ? keymap.of([indentWithTab]) : []];
}

export function buildState(opts: EditorOptions): EditorState {
	return EditorState.create({
		doc: opts.doc,
		extensions: [
			opts.editCompartment.of(editExtension(opts.editing)),
			// Focusable even when not editable, so the keymaps (search, folding, select all) work.
			EditorView.contentAttributes.of({ tabindex: "0" }),
			history(),
			EditorView.updateListener.of((update) => {
				if (update.docChanged) opts.onDocChanged();
			}),
			lineNumbers(),
			codeFolding(),
			foldGutter(),
			bracketMatching(),
			search({ top: true }),
			searchPhrases,
			keymap.of([...searchKeymap, ...foldKeymap, ...historyKeymap, ...defaultKeymap]),
			syntaxHighlighting(highlighter),
			wrappedIndentation,
			opts.stream ? [indentFolding, streamHighlighting] : [],
			opts.language ?? [],
			opts.wrapCompartment.of(wrapExtension(opts.wrap)),
		],
	});
}
