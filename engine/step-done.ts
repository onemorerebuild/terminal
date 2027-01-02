// What `pi` gets in a step of the engine: the tool that ends the step, and no `gh` or `git push`.
import * as fs from "node:fs";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { stopCommands } from "../.pi/extensions/tickets/commands.ts";
import { personal } from "../.pi/extensions/tickets/rules.ts";
import { type Job, jobFile } from "./agreement.ts";

export default function (pi: ExtensionAPI) {
	const { outcomes }: Job = JSON.parse(fs.readFileSync(jobFile(process.env.ENGINE_RUN!), "utf8"));
	const choices = outcomes.map((outcome) => `\`${outcome}\``).join(", ");
	stopCommands(pi);
	pi.registerTool({
		name: "step_done",
		label: "End the step",
		description: `End your step, once, as the last thing you do. outcome is one of ${choices}. text is all that the next step and the user get from you: your instructions say what goes in it for each outcome.`,
		promptSnippet: "End your step with an outcome and a text",
		parameters: Type.Object({ outcome: Type.String(), text: Type.String() }),
		async execute(_id, { outcome, text }) {
			if (!outcomes.includes(outcome)) throw new Error(`There is no outcome "${outcome}" here. Choose one of ${choices}.`);
			const reason = personal(text);
			if (reason) throw new Error(reason);
			return { content: [{ type: "text" as const, text: "The step is done." }], details: { outcome, text }, terminate: true };
		},
	});
}
