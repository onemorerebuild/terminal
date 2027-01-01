// Starts an agent of a round, that has no ticket of its own.
import * as fs from "node:fs";
import * as path from "node:path";
import { logs, longCommand, root } from "./github.ts";
import { agentArgs, type Profile, toolProblemIn, withSkills } from "./profiles.ts";

const AGENT_MINUTES = 60;

export async function roundAgent(profile: Profile, role: "refine" | "plan" | "keep", session: string, task: string): Promise<void> {
	const { model } = profile;
	if (!model) throw new Error(`The profile ${profile.name} has no model.`);
	const args = ["-p", "-na", "-nc", "--session-id", session, "-e", path.join(import.meta.dirname, "index.ts"), ...agentArgs(root, { ...profile, model }), withSkills(profile, task)];
	const log = path.join(logs, `${session}.log`);
	const env = ["-u", "TICKET", `TICKET_ROLE=${role}`, `TICKET_PROFILE=${profile.name}`, `TICKET_TOOLS=${profile.tools.join(",")}`];
	try {
		await longCommand("env", [...env, "pi", ...args], root, log, AGENT_MINUTES);
	} catch (error) {
		const reason = toolProblemIn(fs.readFileSync(log, "utf8"));
		throw reason ? new Error(reason) : error;
	}
}
