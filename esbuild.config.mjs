import esbuild from "esbuild";
import process from "process";
// Node ships the list itself; the builtin-modules package is no longer needed.
import { builtinModules } from "node:module";

const banner = `/* Code Reader — bundled build. Do not edit directly; edit src/ and rebuild. */`;

const prod = process.argv[2] === "production";

const context = await esbuild.context({
	banner: { js: banner },
	entryPoints: ["src/main.ts"],
	bundle: true,
	external: [
		"obsidian",
		"electron",
		// Obsidian ships these; bundling a second copy breaks CodeMirror ("multiple instances of @codemirror/state").
		"@codemirror/autocomplete",
		"@codemirror/collab",
		"@codemirror/commands",
		"@codemirror/language",
		"@codemirror/lint",
		"@codemirror/search",
		"@codemirror/state",
		"@codemirror/view",
		"@lezer/common",
		"@lezer/highlight",
		"@lezer/lr",
		...builtinModules, ...builtinModules.map((m) => `node:${m}`)],
	format: "cjs",
	target: "es2018",
	// Compile import() of externals (electron) to a lazy require(): a native dynamic import
	// cannot resolve "electron" inside Obsidian.
	supported: { "dynamic-import": false },
	logLevel: "info",
	sourcemap: prod ? false : "inline",
	treeShaking: true,
	outfile: "main.js",
});

if (prod) {
	await context.rebuild();
	process.exit(0);
} else {
	await context.watch();
}
