import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default function (pi: ExtensionAPI) {
	let watcher: fs.FSWatcher | undefined;

	pi.on("session_start", async (_event, ctx) => {
		const folder = path.join(os.homedir(), ".worktrees", path.basename(ctx.cwd), "logs");
		const signal = path.join(folder, "signal");
		if (!ctx.hasUI || !fs.existsSync(folder)) return;

		watcher = fs.watch(folder, (_kind, name) => {
			if (name !== "signal" || !fs.existsSync(signal)) return;
			const content = fs.readFileSync(signal, "utf-8").trim();
			if (!content) return;
			fs.rmSync(signal);
			pi.sendMessage(
				{ customType: "chain-signal", content: `The chain of agents: ${content}`, display: true },
				{ triggerTurn: true, deliverAs: "followUp" },
			);
		});
		ctx.ui.notify("Listening to the chain of agents", "info");
	});

	pi.on("session_shutdown", async () => {
		watcher?.close();
		watcher = undefined;
	});
}
