// One round: a refiner works out what came in Next together, then the planner orders. Runs on its own, a look at the board starts it.
import { setTimeout as wait } from "node:timers/promises";
import { refiningAgent, waitsForPlanner } from "./agent.ts";
import { roomForAgent } from "./computer.ts";
import { askApproval, checkAccount, isAlive, openTickets, queueFile, root, tell, withPlanner } from "./github.ts";
import { readProfile } from "./profiles.ts";
import { changeQueue, readQueue } from "./queue.ts";
import { endRefiner, hasTurn } from "./refiners.ts";
import { toRefine } from "./rules.ts";
import { runRound } from "./schedule.ts";

const started = Date.now();
const task = (numbers: number[]) =>
	`Refine these tickets from Next: ${numbers.map((number) => `#${number}`).join(", ")}. Other refiners work at the same time: ticket_list says on what, leave that to them.`;
try {
	while (!changeQueue(queueFile, (queue) => hasTurn(queue, process.pid, isAlive))) await wait(1000);
	await roomForAgent();
	// The board can have changed by now.
	const inNext = toRefine(await openTickets()).map(({ number }) => number);
	const numbers = process.argv.slice(2).map(Number).filter((number) => inNext.includes(number));
	if (numbers.length) await runRound(numbers, {
		refine: async () => {
			await checkAccount();
			await refiningAgent(readProfile(root, "refine"), "refine", `refine-${started}`, task(numbers), numbers);
		},
		plan: async () => {
			waitsForPlanner();
			await withPlanner(async () => {
				await roomForAgent();
				await refiningAgent(readProfile(root, "plan"), "plan", `plan-${started}`, "Plan the order of all tickets that are not done.", numbers);
			});
		},
		workedOn: () => readQueue(queueFile).refiners.find(({ pid }) => pid === process.pid)!.tickets,
		tickets: openTickets,
		tell,
		askApproval,
		refineLog: `refine-${started}.log`,
	});
} catch (error) {
	console.error(error);
	tell("stopped", `The round stopped: ${(error as Error).message}. See refine.log.`);
} finally {
	changeQueue(queueFile, (queue) => endRefiner(queue, process.pid));
}
