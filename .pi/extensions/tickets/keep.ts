// One round of the keeper: it looks through all of Ideas and Backlog. Runs on its own.
import * as fs from "node:fs";
import { roundAgent } from "./agent.ts";
import { checkAccount, keepLock, openTickets, queueFile, root, take, tell } from "./github.ts";
import { readNamedProfile } from "./profiles.ts";
import { passedOver, readQueue } from "./queue.ts";

// What a dead round left is removed by the first try, the second one takes it.
if (!take(keepLock) && !take(keepLock)) process.exit();
const session = `keep-${Date.now()}`;
try {
	await checkAccount();
	const before = await openTickets();
	await roundAgent(readNamedProfile(root, "keeper"), "keep", session, "Look through all of Ideas and Backlog.");
	const left = passedOver(readQueue(queueFile), before, await openTickets());
	if (left.length) throw new Error(`it did not look at ${left.map((number) => `#${number}`).join(", ")}`);
} catch (error) {
	console.error(error);
	tell("stopped", `The keeper stopped: ${(error as Error).message}. The rest goes along with the next round, see ${session}.log.`);
} finally {
	fs.rmSync(keepLock, { force: true });
}
