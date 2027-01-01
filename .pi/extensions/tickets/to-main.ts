// One look at what goes from dev to main, without a model. Runs on its own, a window of pi starts it every minute.
import * as fs from "node:fs";
import { DEV, hasDev } from "./branches.ts";
import { checkAccount, closeAsDone, fetchOrigin, git, isIn, isOnMain, lock, move, openPullRequest, openTickets, progressOf, pullRequestOf, readTicket, root, saveProgress, take, tell, toMainLock, withOrigin, withProgress } from "./github.ts";
import { reviewText, toMainText, toMainTitle } from "./rules.ts";
import { pullRequestTemplate } from "./templates.ts";

const BRANCH = "to-main";

async function inDevWhere(isTrue: (commit: string) => Promise<boolean>): Promise<number[]> {
	const numbers: number[] = [];
	for (const number of withProgress()) {
		const { inDev } = progressOf(number);
		if (inDev && (await isTrue(inDev))) numbers.push(number);
	}
	return numbers;
}

/** The features of these tickets that have nothing else left. */
async function finishedWith(tickets: number[]): Promise<number[]> {
	const features = new Set((await Promise.all(tickets.map(readTicket))).flatMap(({ feature }) => feature ?? []));
	const left = (await openTickets()).filter(({ number }) => !tickets.includes(number));
	return [...features].filter((feature) => !left.some((ticket) => ticket.feature === feature));
}

async function finishOnMain(): Promise<void> {
	const tickets = await inDevWhere(isOnMain);
	if (!tickets.length) return;
	await checkAccount();
	const done = [...tickets, ...(await finishedWith(tickets))];
	for (const number of done) {
		await move(number, "Done");
		await closeAsDone(number);
	}
	// Only now, so that what GitHub refused is done at the next look.
	for (const number of tickets) saveProgress(number, { inDev: undefined });
	tell("merged", `On main: ${done.map((number) => `#${number}`).join(", ")}`);
}

/** The branch is made from one commit of dev, and stays there while its pull request is open. */
async function openNext(last: Awaited<ReturnType<typeof pullRequestOf>>): Promise<void> {
	if (last?.state === "OPEN" || !(await hasDev(root))) return;
	const commit = await git("rev-parse", DEV);
	const isRefused = last?.state === "CLOSED" && last.headRefOid === commit;
	if (isRefused || (await isOnMain(commit))) return;
	await checkAccount();
	const numbers = await inDevWhere((inDev) => isIn(inDev, commit));
	const tickets = await Promise.all(numbers.map(async (number) => ({ number, title: (await readTicket(number)).title, result: progressOf(number).result! })));
	const title = toMainTitle(tickets);
	const body = toMainText(pullRequestTemplate(), tickets);
	await withOrigin(() => git("push", "-q", "origin", `${commit}:refs/heads/${BRANCH}`));
	const link = await openPullRequest(title, BRANCH, body);
	for (const number of numbers) await move(number, "Review");
	tell("test", reviewText(title, link, body), numbers);
}

/** The main folder stays as it is while tickets are built. */
async function renewMainFolder(): Promise<void> {
	if (!take(lock)) return;
	try {
		if ((await git("branch", "--show-current")) === "main") await git("merge", "-q", "--ff-only", "origin/main");
	} finally {
		fs.rmSync(lock);
	}
}

// Another window of pi looks right now.
if (!take(toMainLock)) process.exit();
try {
	// Asked before the fetch, so that what is merged by then is also seen in git.
	const last = await pullRequestOf(BRANCH);
	await fetchOrigin();
	await finishOnMain();
	await openNext(last);
	await renewMainFolder();
} finally {
	fs.rmSync(toMainLock, { force: true });
}
