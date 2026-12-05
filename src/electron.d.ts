// The only part of Electron this plugin uses. Electron is external in esbuild and exists only
// on desktop, so it is imported lazily (see openInDefaultApp in view.ts).
declare module "electron" {
	export const shell: { openPath(path: string): Promise<string> };
}
