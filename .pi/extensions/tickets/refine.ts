// One round: a refiner gets all of Next at once, a checker reads what it wrote, then the planner orders. Runs on its own, the quiet in Next starts it.
import * as fs from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { refiningAgent } from "./agent.ts";
import { askApproval, checkAccount, openTickets, progressOf, refineLock, root, saveProgress, say, take, tell } from "./github.ts";
import { readProfile } from "./profiles.ts";
import { type Checked, pointsText, ticketFile } from "./rules.ts";
import { type RoundTicket, runRound } from "./schedule.ts";

// The queue gives a round once, so it waits while the refiner works on a comment.
while (!take(refineLock)) await wait(1000);
const numbers = process.argv.slice(2).map(Number);
const started = Date.now();
const session = `refine-${started}`;
const checkSession = `check-${started}`;
let looks = 0;
// For the ticket tools of the refiner.
process.env.TICKET_ROUND = String(started);

const refineTask = `Refine all of Next: ${numbers.map((number) => `#${number}`).join(", ")}.`;

const checkTask = (tickets: RoundTicket[]) =>
	`${looks > 1 ? "The refiner repaired what you found. Look once more at the texts as they are now. What is still open?" : "Check these tickets."} Give what you found with ticket_check, for each ticket.\n\n${tickets.map(ticketFile).join("\n")}`;

const repairTask = (found: Checked[]) =>
	`Someone who has only the text and the code checked your tickets, and found this:\n\n${found.map(({ number, points }) => `#${number}:\n${pointsText(points)}`).join("\n\n")}\n\nSolve it in the texts of these tickets. What only the user can choose becomes a question or a proposal in the text. This is not a new round: leave the other tickets as they are.`;

const planTask = (fresh: number[]) =>
	["Plan the order of all tickets that are not done.", fresh.length && `New in Refined, each needs its place: ${fresh.map((number) => `#${number}`).join(", ")}.`].filter(Boolean).join(" ");

try {
	await runRound(numbers, {
		refine: async () => {
			await checkAccount();
			await refiningAgent(readProfile(root, "refine"), "refine", session, refineTask, numbers);
		},
		check: async (tickets) => {
			looks++;
			for (const { number } of tickets) saveProgress(number, { points: undefined });
			await refiningAgent(readProfile(root, "check"), "check", checkSession, checkTask(tickets), tickets.map(({ number }) => number), `${checkSession}-${looks}`);
		},
		pointsOf: (number) => progressOf(number).points,
		repair: async (found) => refiningAgent(readProfile(root, "refine"), "refine", session, repairTask(found), found.map(({ number }) => number), `${session}-repair`),
		sayOpen: async ({ number, points }) => say(number, readProfile(root, "check").name, `Still open after the check:\n\n${pointsText(points)}`),
		plan: async (fresh) => refiningAgent(readProfile(root, "plan"), "plan", `plan-${started}`, planTask(fresh), numbers),
		tickets: openTickets,
		tell,
		askApproval,
		refineLog: `${session}.log`,
	});
} catch (error) {
	console.error(error);
	tell("stopped", `The round stopped: ${(error as Error).message}. See refine.log.`);
} finally {
	fs.rmSync(refineLock, { force: true });
}
