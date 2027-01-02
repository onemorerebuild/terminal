// What the program of a new try gets to know.
import * as path from "node:path";
import { branchName, type Flow, type Job, runFolder, type Ticket as BoardTicket, treeFolder } from "./agreement.ts";
import { nextTry, sentBy } from "./decide.ts";
import type { Run, Ticket } from "./memory.ts";

/** `ticket` is as it is on the board now, and `remembered` how it started. */
export function jobOf(remembered: Ticket, ticket: BoardTicket, flow: Flow, runs: Run[]): Job {
	const { number, title, step: name, answer } = remembered;
	const step = flow.steps[name];
	const attempt = nextTry(runs, name);
	const from = sentBy(flow, runs, name);
	return {
		ticket,
		step: name,
		try: attempt,
		outcomes: Object.keys(step.next),
		worktree: treeFolder(number, title),
		branch: branchName(number, title),
		...(from && { from: { step: from.step, outcome: from.outcome!, text: from.text! } }),
		...(answer !== null && { answer }),
		runs: runs.flatMap((run) => {
			const ran = flow.steps[run.step];
			return "agent" in ran && run.outcome !== null ? { step: run.step, try: run.try, agent: ran.agent, outcome: run.outcome, text: run.text! } : [];
		}),
		...("agent" in step && {
			agent: { profile: step.agent, skills: step.skills, model: step.model[ticket.difficulty], session: path.join(runFolder(number, name, attempt), "session.jsonl") },
		}),
	};
}
