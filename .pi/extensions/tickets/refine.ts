// One round: a refiner gets all of Next at once, then the planner orders. Runs on its own, the quiet in Next starts it.
import * as fs from "node:fs";
import * as path from "node:path";
import { checkAccount, logs, longCommand, openTickets, refineLock, root, take, tell } from "./github.ts";
import { agentArgs, readProfile, toolProblemIn } from "./profiles.ts";
import { runRound } from "./schedule.ts";

const AGENT_MINUTES = 60;

async function agent(step: "refine" | "plan", session: string, task: string): Promise<void> {
	const profile = readProfile(root, step);
	const { model } = profile;
	if (!model) throw new Error(`The profile ${profile.name} has no model.`);
	// Named in the prompt, a skill is surely read. pi does not list every skill to the agent.
	const skills = profile.skills.map((skill) => `/skill:${skill} `).join("");
	const args = ["-p", "-na", "-nc", "--session-id", session, "-e", path.join(import.meta.dirname, "index.ts"), ...agentArgs(root, { ...profile, model }), `${skills}${task}`];
	const log = path.join(logs, `${session}.log`);
	const env = ["-u", "TICKET", `TICKET_ROLE=${step}`, `TICKET_PROFILE=${profile.name}`, `TICKET_TOOLS=${profile.tools.join(",")}`];
	try {
		await longCommand("env", [...env, "pi", ...args], root, log, AGENT_MINUTES);
	} catch (error) {
		const reason = toolProblemIn(fs.readFileSync(log, "utf8"));
		throw reason ? new Error(reason) : error;
	}
}

// What a dead round left is removed by the first try, the second one takes it.
if (!take(refineLock) && !take(refineLock)) process.exit();
const numbers = process.argv.slice(2).map(Number);
const started = Date.now();
try {
	await runRound(numbers, {
		refine: async () => {
			await checkAccount();
			await agent("refine", `refine-${started}`, `Refine all of Next: ${numbers.map((number) => `#${number}`).join(", ")}.`);
		},
		plan: () => agent("plan", `plan-${started}`, "Plan the order of all tickets that are not done."),
		tickets: openTickets,
		tell,
		refineLog: `refine-${started}.log`,
	});
} catch (error) {
	console.error(error);
	tell("stopped", `The round stopped: ${(error as Error).message}. See refine.log.`);
} finally {
	fs.rmSync(refineLock, { force: true });
}
