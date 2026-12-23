// Removes the build output. main.js is the only one; `npm run build` makes it again.
// Keeps node_modules, and the plugin that `npm run deploy` copied into a vault.
import { rmSync } from "node:fs";

// Resolved from this file, so running it from another directory is safe.
rmSync(new URL("main.js", import.meta.url), { force: true });
console.log("[clean] removed main.js");
