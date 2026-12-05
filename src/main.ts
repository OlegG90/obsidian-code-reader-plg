import { Plugin } from "obsidian";

/** Code Reader — scaffold. The read-only view lands in the first feature branch (see spec note CodeReader.md). */
export default class CodeReaderPlugin extends Plugin {
	async onload(): Promise<void> {
		// Intentionally empty: registration of extensions + view comes with v1.
	}
}
