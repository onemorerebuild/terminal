// One round: a refiner gets all of Next at once, then the planner orders. Runs on its own, the quiet in Next starts it.
import * as fs from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { refiningAgent } from "./agent.ts";
import { askApproval, checkAccount, openTickets, refineLock, root, take, tell } from "./github.ts";
import { readProfile } from "./profiles.ts";
import { runRound } from "./schedule.ts";

// The queue gives a round once, so it waits while the refiner works on a comment.
while (!take(refineLock)) await wait(1000);
const numbers = process.argv.slice(2).map(Number);
const started = Date.now();
try {
	await runRound(numbers, {
		refine: async () => {
			await checkAccount();
			await refiningAgent(readProfile(root, "refine"), "refine", `refine-${started}`, `Refine all of Next: ${numbers.map((number) => `#${number}`).join(", ")}.`, numbers);
		},
		plan: async () => refiningAgent(readProfile(root, "plan"), "plan", `plan-${started}`, "Plan the order of all tickets that are not done.", numbers),
		tickets: openTickets,
		tell,
		askApproval,
		refineLog: `refine-${started}.log`,
	});
} catch (error) {
	console.error(error);
	tell("stopped", `The round stopped: ${(error as Error).message}. See refine.log.`);
} finally {
	fs.rmSync(refineLock, { force: true });
}
