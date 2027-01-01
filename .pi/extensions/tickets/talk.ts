// Sorts the comments that a window of pi took, and starts the refiners. With the number of a ticket it is the refiner of the comments there. Runs on its own.
import * as fs from "node:fs";
import { refiningAgent } from "./agent.ts";
import { kindIn, readComments, refineComments, refinerTask, sortComments, sortPrompt, type Taken, toRefineFor } from "./comments.ts";
import { roomForAgent } from "./computer.ts";
import { checkAccount, command, commentsFile, isAlive, isTaken, keepLock, project, queueFile, readTicket, root, sortLock, startScript, take, tell } from "./github.ts";
import { readProfile } from "./profiles.ts";
import { changeQueue } from "./queue.ts";
import { addRefiner, endRefiner, refinerOf } from "./refiners.ts";
import { isAnswered, isForLater, type News } from "./rules.ts";
import { sortModel } from "./templates.ts";

const ONLY_A_MODEL = ["-p", "--no-session", "-na", "-nc", "-ne", "-ns", "-nt", "--no-mcp"];

const statusOf = async (number: number) => (await readTicket(number)).status;
const toHost = ({ kind, text, tickets, comment }: News) => tell(kind, text, tickets, { comment });

async function sort(comment: Taken) {
	const prompt = sortPrompt(await readTicket(comment.number), comment, project.agent);
	const said = await command("pi", [...ONLY_A_MODEL, "--model", sortModel(root), prompt]).catch((error) => {
		console.error(error);
		return "unsure";
	});
	return kindIn(said);
}

async function refine(comment: Taken): Promise<boolean> {
	await roomForAgent();
	try {
		await refiningAgent(readProfile(root, "refine"), "refine", `comment-${comment.id}`, refinerTask(comment), [comment.number]);
	} catch (error) {
		console.error(error);
	}
	return isAnswered((await readTicket(comment.number)).comments, comment.createdAt, project.agent);
}

async function sortAll(): Promise<void> {
	// The window tries again when another one sorts.
	if (!take(sortLock)) return;
	try {
		await sortComments(commentsFile, { statusOf, sort, toHost });
	} finally {
		fs.rmSync(sortLock, { force: true });
	}
}

/** Each ticket gets a refiner of its own. The window tries again when someone else writes the text of that ticket now. */
async function startRefiners(): Promise<void> {
	const numbers = new Set(toRefineFor(readComments(commentsFile)).map(({ number }) => number));
	for (const number of numbers) {
		const isOfKeeper = isForLater({ status: await statusOf(number) });
		changeQueue(queueFile, (queue) => {
			if (refinerOf(queue, number, isAlive) || (isOfKeeper && isTaken(keepLock))) return;
			addRefiner(queue, [number], isAlive, (tickets) => startScript("talk", tickets).pid!);
		});
	}
}

async function refineUnder(number: number): Promise<void> {
	try {
		await checkAccount();
		await refineComments(commentsFile, number, { statusOf, refine, toHost });
	} finally {
		changeQueue(queueFile, (queue) => endRefiner(queue, process.pid));
	}
}

const [number] = process.argv.slice(2).map(Number);
if (number) await refineUnder(number);
else {
	await sortAll();
	await startRefiners();
}
