// One round of the keeper: it looks through all of Ideas and Backlog. Runs on its own.
import * as fs from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { roundAgent } from "./agent.ts";
import { checkAccount, keepLock, openTickets, progressLog, queueFile, root, take, tell } from "./github.ts";
import { lessonsText, readPitfalls, ruleDates } from "./lessons.ts";
import { readNamedProfile } from "./profiles.ts";
import { readLog } from "./progress.ts";
import { passedOver, readQueue } from "./queue.ts";
import { lessonLimits } from "./templates.ts";

// The queue gives a round once, so it waits while the refiner works on a comment.
while (!take(keepLock)) await wait(1000);
const session = `keep-${Date.now()}`;
try {
	await checkAccount();
	const before = await openTickets();
	const pitfalls = readPitfalls(root);
	const open = before.map(({ number }) => number);
	const lessons = lessonsText(readLog(progressLog), pitfalls, await ruleDates(root, pitfalls), open, lessonLimits(root), Date.now());
	await roundAgent(readNamedProfile(root, "keeper"), "keep", session, `Look through all of Ideas and Backlog.\n\n${lessons}`);
	const left = passedOver(readQueue(queueFile), before, await openTickets());
	if (left.length) throw new Error(`it did not look at ${left.map((number) => `#${number}`).join(", ")}`);
} catch (error) {
	console.error(error);
	tell("stopped", `The keeper stopped: ${(error as Error).message}. The rest goes along with the next round, see ${session}.log.`);
} finally {
	fs.rmSync(keepLock, { force: true });
}
