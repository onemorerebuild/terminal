// One look at what goes from dev to main, without a model. Runs on its own, a window of pi starts it every minute.
import * as fs from "node:fs";
import { collisions, DEV, hasDev, MAIN, nextWithoutCollision } from "./branches.ts";
import { changePullRequest, checkAccount, checksOf, closeAsDone, fetchOrigin, git, isBringingMain, isIn, isOnMain, lock, move, openPullRequest, openTickets, progressOf, type PullRequest, pullRequestFile, pullRequestOf, queueFile, readTicket, root, runAgain, saveProgress, take, tell, toMainLock, withOrigin, withProgress } from "./github.ts";
import { bringingMain } from "./loop.ts";
import { wentOnByItself } from "./progress.ts";
import { answerOfChecks, BRANCH, failedText, opened, type OpenPullRequest, readPullRequest, runsOf } from "./pull-request.ts";
import { changeQueue, withdrawPullRequest } from "./queue.ts";
import { reviewText, toMainText, toMainTitle } from "./rules.ts";
import { pullRequestTemplate } from "./templates.ts";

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
	// What still brings main into dev is done when that is on main too.
	const tickets = (await inDevWhere(isOnMain)).filter((number) => !isBringingMain(number));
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

const save = (pullRequest: OpenPullRequest) => fs.writeFileSync(pullRequestFile, JSON.stringify(pullRequest));

const ticketsIn = (commit: string) => inDevWhere((inDev) => isIn(inDev, commit));

async function textFor(numbers: number[]): Promise<{ title: string; body: string }> {
	const tickets = await Promise.all(numbers.map(async (number) => ({ number, title: (await readTicket(number)).title, result: progressOf(number).result!, bringsMain: isBringingMain(number) })));
	return { title: toMainTitle(tickets), body: toMainText(pullRequestTemplate(), tickets) };
}

const putBranchOn = (commit: string) => withOrigin(() => git("push", "-q", "origin", `${commit}:refs/heads/${BRANCH}`));

async function toReview(numbers: number[]): Promise<void> {
	for (const number of numbers.filter((number) => !isBringingMain(number))) await move(number, "Review");
}

/** The branch is made from one commit of dev, and stays there while its pull request is open. Only a collision with main changes that. */
async function openNext(last?: PullRequest): Promise<void> {
	fs.rmSync(pullRequestFile, { force: true });
	if (!(await hasDev(root))) return;
	const commit = await git("rev-parse", DEV);
	const isRefused = last?.state === "CLOSED" && last.headRefOid === commit;
	if (isRefused || (await isOnMain(commit))) return;
	await checkAccount();
	const numbers = await ticketsIn(commit);
	const { title, body } = await textFor(numbers);
	await putBranchOn(commit);
	await openPullRequest(title, BRANCH, body);
	save(opened(commit));
	await toReview(numbers);
}

async function goOnWith(commit: string): Promise<void> {
	await checkAccount();
	const numbers = await ticketsIn(commit);
	const { title, body } = await textFor(numbers);
	// Before the push, after which it does not collide and nothing would change the text any more.
	await changePullRequest(BRANCH, title, body);
	await putBranchOn(commit);
	save(opened(commit));
	await toReview(numbers);
}

/** The builder of a ticket that is in dev gets it, the user already approved that one. */
async function giveToBuilder(collided: string[]): Promise<void> {
	const [number] = await ticketsIn(DEV);
	if (number === undefined) throw new Error(`The pull request to main collides in ${collided.join(", ")}, and no ticket in dev has a builder for it.`);
	await checkAccount();
	// First, so that it is tried again when GitHub refuses it.
	await wentOnByItself(number, `The pull request to \`main\` collides with it in ${collided.join(", ")}. The builder brings \`main\` into \`dev\`.`);
	saveProgress(number, { loop: bringingMain(collided, await git("rev-parse", MAIN)) });
	await move(number, "Approved");
}

async function followChecks({ title, body, url }: PullRequest, now: OpenPullRequest): Promise<void> {
	const goTo = (state: OpenPullRequest["state"]) => (now.state === state ? now : { ...now, state, since: Date.now() });
	const answer = answerOfChecks(await checksOf(BRANCH), now.runAgain);
	if (answer.state === "checks") return save(goTo("checks"));
	if (answer.state === "run again") {
		await checkAccount();
		for (const run of runsOf(answer.checks)) await runAgain(run);
		const again = Object.fromEntries(answer.checks.map(({ name, link }) => [name, link]));
		return save({ ...opened(now.commit), runAgain: { ...now.runAgain, ...again }, told: now.told, triedAgain: now.triedAgain });
	}
	const text = answer.state === "failed" ? failedText(answer.failed, url) : reviewText(title, url, body);
	if (!now.told.includes(text)) {
		changeQueue(queueFile, withdrawPullRequest);
		tell("test", text, await ticketsIn(now.commit), answer.state === "ready" ? { link: url } : {});
	}
	save({ ...goTo(answer.state), told: [...new Set([...now.told, text])] });
}

async function followOpen(request: PullRequest): Promise<void> {
	const commit = request.headRefOid;
	const before = readPullRequest(pullRequestFile);
	const now = before?.commit === commit ? before : opened(commit);
	// Asked before dev is read, the chain first puts the work in dev.
	const isBrought = withProgress().some(isBringingMain);
	const collided = await collisions(root, MAIN, commit);
	if (!collided.length) return followChecks(request, now);
	changeQueue(queueFile, withdrawPullRequest);
	const next = await nextWithoutCollision(root, commit);
	if (next) return goOnWith(next);
	if (!isBrought) await giveToBuilder(collided);
	save({ ...now, state: "collides", told: [] });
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
	await (last?.state === "OPEN" ? followOpen(last) : openNext(last));
	await renewMainFolder();
} finally {
	fs.rmSync(toMainLock, { force: true });
}
