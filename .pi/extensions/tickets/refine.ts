// One round of refining: a refiner gets all of Next at once. Runs on its own, the quiet in Next starts it.
import * as fs from "node:fs";
import * as path from "node:path";
import { checkAccount, logs, longCommand, refineLock, root, take, tell, waitingTickets } from "./github.ts";
import { agentArgs, readProfile, toolProblemIn } from "./profiles.ts";
import { toRefine } from "./rules.ts";

const REFINE_MINUTES = 60;

async function refiner(numbers: number[], session: string): Promise<void> {
	const profile = readProfile(root, "refine");
	const { model } = profile;
	if (!model) throw new Error(`The profile ${profile.name} has no model.`);
	// Named in the prompt, a skill is surely read. pi does not list every skill to the agent.
	const skills = profile.skills.map((skill) => `/skill:${skill} `).join("");
	const prompt = `${skills}Refine all of Next: ${numbers.map((number) => `#${number}`).join(", ")}.`;
	const args = ["-p", "-na", "-nc", "--session-id", session, "-e", path.join(import.meta.dirname, "index.ts"), ...agentArgs(root, { ...profile, model }), prompt];
	const log = path.join(logs, `${session}.log`);
	const env = ["-u", "TICKET", "TICKET_ROLE=refine", `TICKET_TOOLS=${profile.tools.join(",")}`];
	try {
		await longCommand("env", [...env, "pi", ...args], root, log, REFINE_MINUTES);
	} catch (error) {
		const reason = toolProblemIn(fs.readFileSync(log, "utf8"));
		throw reason ? new Error(reason) : error;
	}
}

// What a dead round left is removed by the first try, the second one takes it.
if (!take(refineLock) && !take(refineLock)) process.exit();
const numbers = process.argv.slice(2).map(Number);
const session = `refine-${Date.now()}`;
try {
	await checkAccount();
	await refiner(numbers, session);
	const left = toRefine(await waitingTickets()).filter((number) => numbers.includes(number));
	if (left.length) throw new Error(`${left.map((number) => `#${number}`).join(", ")} did not get to Refined`);
} catch (error) {
	console.error(error);
	// No tickets, so that it stays in the queue until the user heard it.
	tell("stopped", `The refiner stopped: ${(error as Error).message}. The rest goes along with the next round, see ${session}.log.`);
} finally {
	fs.rmSync(refineLock, { force: true });
}
