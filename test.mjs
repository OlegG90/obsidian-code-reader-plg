// Runs the tests in test/ with Node's own runner. esbuild bundles them first, as
// it does the plugin; `obsidian` has only types outside the app, so the classes
// that the tested modules extend are empty here.
import esbuild from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const names = readdirSync(join(root, "test")).filter((name) => name.endsWith(".test.ts"));
// Without this an empty folder would pass.
if (!names.length) throw new Error("no tests in test/");

const obsidianStub = {
	name: "obsidian-stub",
	setup(build) {
		build.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "stub" }));
		build.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export class Modal {}\nexport class Setting {}\n" }));
	},
};

const outdir = mkdtempSync(join(tmpdir(), "code-reader-test-"));
try {
	await esbuild.build({
		absWorkingDir: root,
		entryPoints: names.map((name) => join("test", name)),
		bundle: true,
		platform: "node",
		format: "cjs",
		outExtension: { ".js": ".cjs" },
		sourcemap: "inline",
		plugins: [obsidianStub],
		logLevel: "warning",
		outdir,
	});
	const files = names.map((name) => join(outdir, name.replace(/\.ts$/, ".cjs")));
	process.exitCode = spawnSync(process.execPath, ["--enable-source-maps", "--test", ...files], { stdio: "inherit" }).status ?? 1;
} finally {
	rmSync(outdir, { recursive: true, force: true });
}
