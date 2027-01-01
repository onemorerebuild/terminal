// One round: a refiner gets all of Next at once, then the planner orders. Runs on its own, the quiet in Next starts it.
import * as fs from "node:fs";
import { roundAgent } from "./agent.ts";
import { checkAccount, openTickets, refineLock, root, take, tell } from "./github.ts";
import { readProfile } from "./profiles.ts";
import { runRound } from "./schedule.ts";

// What a dead round left is removed by the first try, the second one takes it.
if (!take(refineLock) && !take(refineLock)) process.exit();
const numbers = process.argv.slice(2).map(Number);
const started = Date.now();
try {
	await runRound(numbers, {
		refine: async () => {
			await checkAccount();
			await roundAgent(readProfile(root, "refine"), "refine", `refine-${started}`, `Refine all of Next: ${numbers.map((number) => `#${number}`).join(", ")}.`);
		},
		plan: async () => roundAgent(readProfile(root, "plan"), "plan", `plan-${started}`, "Plan the order of all tickets that are not done."),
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
