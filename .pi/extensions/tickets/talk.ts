// Sorts the comments that a window of pi took, and lets the refiner do what is for it. Runs on its own.
import * as fs from "node:fs";
import { refiningAgent } from "./agent.ts";
import { kindIn, readComments, refineComments, refinerTask, sortComments, sortPrompt, type Taken, toRefineFor } from "./comments.ts";
import { checkAccount, command, commentsFile, keepLock, project, readTicket, refineLock, root, sortLock, take, tell } from "./github.ts";
import { readProfile } from "./profiles.ts";
import { isAnswered, type News } from "./rules.ts";
import { sortModel } from "./templates.ts";

const ONLY_A_MODEL = ["-p", "--no-session", "-na", "-nc", "-ne", "-ns", "-nt", "--no-mcp"];

async function whenFree(lock: string, work: () => Promise<void>): Promise<void> {
	// The window tries again when another one has it.
	if (!take(lock)) return;
	try {
		await work();
	} finally {
		fs.rmSync(lock, { force: true });
	}
}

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
	try {
		await refiningAgent(readProfile(root, "refine"), "refine", `comment-${comment.id}`, refinerTask(comment), [comment.number]);
	} catch (error) {
		console.error(error);
	}
	return isAnswered((await readTicket(comment.number)).comments, comment.createdAt, project.agent);
}

await whenFree(sortLock, () => sortComments(commentsFile, { statusOf, sort, toHost }));
if (toRefineFor(readComments(commentsFile)).length)
	// A round and the keeper write texts too, and would put an older one back.
	await whenFree(refineLock, () =>
		whenFree(keepLock, async () => {
			await checkAccount();
			await refineComments(commentsFile, { statusOf, refine, toHost });
		}),
	);
