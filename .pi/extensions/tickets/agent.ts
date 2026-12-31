// Runs a refiner or a planner on its own, without a window of pi.
import * as fs from "node:fs";
import * as path from "node:path";
import { logs, longCommand, root } from "./github.ts";
import { agentArgs, readProfile, toolProblemIn, withSkills } from "./profiles.ts";

const AGENT_MINUTES = 60;

export async function agent(step: "refine" | "plan", session: string, task: string): Promise<void> {
	const profile = readProfile(root, step);
	const { model } = profile;
	if (!model) throw new Error(`The profile ${profile.name} has no model.`);
	const args = ["-p", "-na", "-nc", "--session-id", session, "-e", path.join(import.meta.dirname, "index.ts"), ...agentArgs(root, { ...profile, model }), withSkills(profile, task)];
	const log = path.join(logs, `${session}.log`);
	const env = ["-u", "TICKET", `TICKET_ROLE=${step}`, `TICKET_PROFILE=${profile.name}`, `TICKET_TOOLS=${profile.tools.join(",")}`];
	try {
		await longCommand("env", [...env, "pi", ...args], root, log, AGENT_MINUTES);
	} catch (error) {
		const reason = toolProblemIn(fs.readFileSync(log, "utf8"));
		throw reason ? new Error(reason) : error;
	}
}
