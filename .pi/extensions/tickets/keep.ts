// One round of the keeper: it looks through all of Ideas and Backlog. Runs on its own.
import * as fs from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { roundAgent } from "./agent.ts";
import { roomForAgent } from "./computer.ts";
import { checkAccount, isAlive, keepLock, openTickets, progressLog, queueFile, root, take, tell } from "./github.ts";
import { lessonsText, readPitfalls, ruleDates } from "./lessons.ts";
import { readNamedProfile } from "./profiles.ts";
import { readLog } from "./progress.ts";
import { changeQueue, passedOver, readQueue } from "./queue.ts";
import { refinerOf } from "./refiners.ts";
import { isForLater } from "./rules.ts";
import { lessonLimits } from "./templates.ts";

// Another one is just done.
while (!take(keepLock)) await wait(1000);
const session = `keep-${Date.now()}`;
try {
	await checkAccount();
	const forLater = (await openTickets()).filter(isForLater);
	// The refiner of a comment writes the text of its ticket too.
	while (changeQueue(queueFile, (queue) => forLater.some(({ number }) => refinerOf(queue, number, isAlive)))) await wait(1000);
	await roomForAgent();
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
