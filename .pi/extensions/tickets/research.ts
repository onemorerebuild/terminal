// A researcher answers one question on its own, the one that asked only gets its handover.
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { StringEnum } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { roomForAgent } from "./computer.ts";
import { logs, longCommand, root } from "./github.ts";
import { handoverText, wrongHandover } from "./rules.ts";
import { agentArgs, readNamedProfile, withSkills } from "./profiles.ts";
import { difficultyModels, difficultyNames } from "./templates.ts";

const RESEARCH_MINUTES = 60;

export function handoverTool(pi: ExtensionAPI, file: string): void {
	pi.registerTool({
		name: "research_handover",
		label: "Hand over the answer",
		description: "Give your handover to the one who asked, once, when the question is answered. proof is how you saw it, with the numbers or the links. Every part is required.",
		promptSnippet: "Give your handover, the one who asked gets only this",
		parameters: Type.Object({ question: Type.String(), answer: Type.String(), proof: Type.String(), not_looked_at: Type.String() }),
		async execute(_id, handover) {
			const reason = wrongHandover(handover);
			if (reason) throw new Error(reason);
			fs.writeFileSync(file, handoverText(handover));
			return { content: [{ type: "text" as const, text: "The handover is given." }], details: {}, terminate: true };
		},
	});
}

/** Gives what the one that asked has to hear. */
async function research(question: string, difficulty: string, folder: string): Promise<string> {
	const profile = { ...readNamedProfile(root, "researcher"), model: difficultyModels(root, difficulty).build };
	const name = path.join(logs, `research-${randomUUID()}`);
	const handover = `${name}.md`;
	const log = `${name}.log`;
	const env = ["TICKET_ROLE=research", `TICKET_PROFILE=${profile.name}`, `TICKET_TOOLS=${profile.tools.join(",")}`, `RESEARCH_HANDOVER=${handover}`];
	const args = ["-p", "-na", "-nc", "-e", path.join(import.meta.dirname, "index.ts"), ...agentArgs(root, profile), withSkills(profile, `Your question: ${question}`)];
	fs.mkdirSync(logs, { recursive: true });
	await roomForAgent();
	// What it left behind tells whether there is an answer, not how it ended.
	await longCommand("env", [...env, "pi", ...args], folder, log, RESEARCH_MINUTES).catch(() => {});
	if (!fs.existsSync(handover)) return `The researcher stopped without an answer to: ${question}\nWhat it did is in ${log}.`;
	return `The handover of the researcher:\n\n${fs.readFileSync(handover, "utf8")}`;
}

/** Gives whether a researcher of this pi is still running. */
export function researchTool(pi: ExtensionAPI): () => boolean {
	const running = new Set<Promise<void>>();
	let closed = false;

	pi.registerTool({
		name: "research",
		label: "Send a researcher",
		description: "Send a researcher to find the answer to one question, by reading code, running something or searching the web. It does not see this conversation, so the question has to stand on its own. You can go on, its handover comes by itself when it is ready. More can run at the same time. Research is part of refining: put the answer in the ticket it was for.",
		promptSnippet: "Send a researcher to search or measure something, and go on",
		parameters: Type.Object({ question: Type.String(), difficulty: Type.Optional(StringEnum(difficultyNames(root))) }),
		async execute(_id, { question, difficulty = "Simple" }, _signal, _onUpdate, ctx) {
			const work: Promise<void> = research(question, difficulty, ctx.cwd)
				.catch((error) => `The researcher stopped without an answer to: ${question}\n${error.message}`)
				.then((content) => {
					running.delete(work);
					if (!closed) pi.sendMessage({ customType: "research", content, display: true }, { triggerTurn: true, deliverAs: "followUp" });
				});
			running.add(work);
			return { content: [{ type: "text" as const, text: "The researcher is on its way. Its handover comes by itself, do not wait for it." }], details: {} };
		},
	});

	// Without a screen pi ends with the last answer, so it has to stay for the handovers.
	pi.on("agent_before_settle", async (_event, ctx) => {
		if (ctx.hasUI || !running.size) return;
		await Promise.race(running);
		return { continue: true };
	});
	pi.on("session_shutdown", async () => {
		closed = true;
	});
	return () => running.size > 0;
}
