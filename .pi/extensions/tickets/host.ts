// The pi that the user talks with, with what the profile host gives it.
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import type { Profile } from "./profiles.ts";

async function chooseModel(pi: ExtensionAPI, ctx: ExtensionContext, chosen: string): Promise<void> {
	const [, provider = "", id = "", thinking = ""] = chosen.match(/^([^/]+)\/(.+):(\w+)$/) ?? [];
	const model = ctx.modelRegistry.find(provider, id);
	if (!model || !(await pi.setModel(model))) return ctx.ui.notify(`The host can not use the model ${chosen}.`, "error");
	pi.setThinkingLevel(thinking as ReturnType<ExtensionAPI["getThinkingLevel"]>);
}

/** With --plain pi stays as the user has it: `addTools` is not called, and nothing else is changed. */
export function startHost(pi: ExtensionAPI, profile: Profile, argv: string[], addTools: () => void): void {
	pi.registerFlag("plain", { description: "An ordinary pi, not the host", type: "boolean" });
	// The value of a flag is only known after the tools have to be there.
	if (argv.includes("--plain")) return;
	addTools();
	pi.on("session_start", async (_event, ctx) => {
		pi.setActiveTools(profile.tools);
		// A session that goes on keeps the model that was chosen in it.
		if (ctx.sessionManager.getEntries().some((entry) => entry.type === "message")) return;
		await chooseModel(pi, ctx, profile.model!);
	});
	pi.on("before_agent_start", async (event) => {
		pi.setActiveTools(profile.tools);
		event.systemPromptOptions.skills = [];
		event.systemPromptOptions.sections.host = profile.text;
	});
	// Another extension can turn a tool on again, and codemode can call tools that are off.
	pi.on("tool_call", async ({ toolName }) => {
		if (!profile.tools.includes(toolName)) return { block: true, reason: `The host does not have ${toolName}.` };
	});
}
