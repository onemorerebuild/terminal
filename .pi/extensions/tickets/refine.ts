// One round: a refiner works out what came in Next together, a checker reads what it wrote, then the planner orders. Runs on its own, a look at the board starts it.
import { setTimeout as wait } from "node:timers/promises";
import { refiningAgent, waitsFor } from "./agent.ts";
import { roomForAgent } from "./computer.ts";
import { askApproval, checkAccount, isAlive, openTickets, progressOf, queueFile, root, saveProgress, say, tell, withPlanner } from "./github.ts";
import { readProfile } from "./profiles.ts";
import { changeQueue, readQueue } from "./queue.ts";
import { endRefiner, hasTurn } from "./refiners.ts";
import { type Checked, pointsText, ticketFile, toRefine } from "./rules.ts";
import { type RoundTicket, runRound } from "./schedule.ts";

const started = Date.now();
const session = `refine-${started}`;
const checkSession = `check-${started}`;
let looks = 0;
// For the ticket tools of the refiner.
process.env.TICKET_ROUND = String(started);

const refineTask = (numbers: number[]) =>
	`Refine these tickets from Next: ${numbers.map((number) => `#${number}`).join(", ")}. Other refiners work at the same time: ticket_list says on what, leave that to them.`;

const checkTask = (tickets: RoundTicket[]) =>
	`${looks > 1 ? "The refiner repaired what you found. Look once more at the texts as they are now. What is still open?" : "Check these tickets."} Give what you found with ticket_check, for each ticket.\n\n${tickets.map(ticketFile).join("\n")}`;

const repairTask = (found: Checked[]) =>
	`Someone who has only the text and the code checked your tickets, and found this:\n\n${found.map(({ number, points }) => `#${number}:\n${pointsText(points)}`).join("\n\n")}\n\nSolve it in the texts of these tickets. What only the user can choose becomes a question or a proposal in the text. This is not a new round: leave the other tickets as they are.`;

const planTask = (fresh: number[]) =>
	["Plan the order of all tickets that are not done.", fresh.length && `New in Refined, each needs its place: ${fresh.map((number) => `#${number}`).join(", ")}.`].filter(Boolean).join(" ");

async function roomInRound(): Promise<void> {
	waitsFor("refine");
	await roomForAgent();
}

try {
	while (!changeQueue(queueFile, (queue) => hasTurn(queue, process.pid, isAlive))) await wait(1000);
	await roomForAgent();
	// The board can have changed by now.
	const inNext = toRefine(await openTickets()).map(({ number }) => number);
	const numbers = process.argv.slice(2).map(Number).filter((number) => inNext.includes(number));
	if (numbers.length) await runRound(numbers, {
		refine: async () => {
			await checkAccount();
			await refiningAgent(readProfile(root, "refine"), "refine", session, refineTask(numbers), numbers);
		},
		check: async (tickets) => {
			looks++;
			for (const { number } of tickets) saveProgress(number, { points: undefined });
			await roomInRound();
			await refiningAgent(readProfile(root, "check"), "check", checkSession, checkTask(tickets), tickets.map(({ number }) => number), `${checkSession}-${looks}`);
		},
		pointsOf: (number) => progressOf(number).points,
		repair: async (found) => {
			await roomInRound();
			await refiningAgent(readProfile(root, "refine"), "refine", session, repairTask(found), found.map(({ number }) => number), `${session}-repair`);
		},
		sayOpen: async ({ number, points }) => say(number, readProfile(root, "check").name, `Still open after the check:\n\n${pointsText(points)}`),
		plan: async (fresh) => {
			waitsFor("plan");
			await withPlanner(async () => {
				await roomForAgent();
				await refiningAgent(readProfile(root, "plan"), "plan", `plan-${started}`, planTask(fresh), numbers);
			});
		},
		workedOn: () => readQueue(queueFile).refiners.find(({ pid }) => pid === process.pid)!.tickets,
		tickets: openTickets,
		tell,
		askApproval,
		refineLog: `${session}.log`,
	});
} catch (error) {
	console.error(error);
	tell("stopped", `The round stopped: ${(error as Error).message}. See refine.log.`);
} finally {
	changeQueue(queueFile, (queue) => endRefiner(queue, process.pid));
}
