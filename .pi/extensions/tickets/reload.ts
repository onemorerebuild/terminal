// The host reloads itself when the main folder got a newer version of its tools.
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { command } from "./github.ts";

const RELOAD = "reload-tools";

/** Gives what to call now and then. It reloads only when no answer can get lost by it. */
export function reloadWhenNewer(pi: ExtensionAPI, repo: string, isResearching: () => boolean): (ctx: ExtensionContext) => Promise<void> {
	const toolsVersion = () => command("git", ["rev-parse", "HEAD:.pi"], repo);
	let loaded: string;
	pi.registerCommand(RELOAD, { description: "Reload after the ticket tools changed", handler: async (_args, ctx) => ctx.reload() });
	pi.on("session_start", async () => {
		loaded = await toolsVersion();
	});
	return async (ctx) => {
		if ((await toolsVersion()) === loaded) return;
		// A tool can not reload pi, only a command can.
		if (ctx.isIdle() && !isResearching()) pi.sendUserMessage(`/${RELOAD}`, { expandPromptTemplates: true });
	};
}
