// One look for what stands still, which it lets go on once, and for the lines of the board. Without a model. Runs on its own, a window of pi starts it every minute.
import * as fs from "node:fs";
import * as path from "node:path";
import { boardLink, checkAccount, checksOf, isAlive, isTaken, lock, logs, move, openTickets, progressOf, project, pullRequestFile, pullRequestOf, queueFile, root, runOf, saidLog, saveProgress, startScript, startStep, stopRun, take, tell, waitingTickets, watchLock, withToMain, writeLines } from "./github.ts";
import { changedLines, type LineFacts } from "./board-line.ts";
import { overdueNews } from "./brief.ts";
import { triedAgain, wentOnByItself } from "./progress.ts";
import { BRANCH, readPullRequest, runsOf, withStopped } from "./pull-request.ts";
import { changeQueue, readQueue } from "./queue.ts";
import { giveRound, refinerOf } from "./refiners.ts";
import { overTimeText, type Said, type Seen, type Standstill, standstills, standstillText, type TimedStep, toTell } from "./standstill.ts";
import { briefAfterMinutes, longestMinutes } from "./templates.ts";

const LAST_LINES = 10;
const LINE_CHARACTERS = 300;

const seenFile = path.join(logs, "standstills.json");

const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
const writtenAt = (file: string) => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;

const newestRound = () => fs.readdirSync(logs).filter((name) => /^refine-\d+\.log$/.test(name)).sort().at(-1) ?? "refine.log";

/** The log of the agent that is too long at it, else the one of the script. */
function logOf({ tickets: [number], step, why, since }: Standstill): string {
	if (step === "refine") {
		const log = why === "over time" && readQueue(queueFile).refiners.find((refiner) => refiner.since === since)?.log;
		return log ? `${log}.log` : newestRound();
	}
	if (why === "over time" && (step === "build" || step === "review")) return `${progressOf(number)[step]}.log`;
	// What waits for CI without this waits for the checks of the pull request.
	if (why === "over time" && step === "CI" && !progressOf(number).ci) return "to-main.log";
	return "chain.log";
}

function lastLines(name: string): string {
	const lines = read(path.join(logs, name)).trimEnd().split("\n");
	return lines.slice(-LAST_LINES).map((line) => line.slice(0, LINE_CHARACTERS)).join("\n");
}

const startedAgain = (step: TimedStep) => `Nothing ran for it. This step was started again: ${step}.`;

async function stepAgain(number: number, step: TimedStep, status: string): Promise<boolean> {
	// The chain goes on by itself with what is approved or waits for CI.
	if (status !== "Approved" && !progressOf(number).ci) await move(number, "Approved");
	await triedAgain(number, step, startedAgain(step));
	startScript("chain");
	return true;
}

async function refineAgain(numbers: number[]): Promise<boolean> {
	const left = changeQueue(queueFile, (queue) => {
		// A window can have given them meanwhile.
		const free = numbers.filter((number) => !refinerOf(queue, number, isAlive));
		if (free.length) giveRound(queue, free, isAlive, (tickets) => startScript("refine", tickets).pid!);
		return free;
	});
	for (const number of left) await triedAgain(number, "refine", startedAgain("refine"));
	return true;
}

async function ciAgain(number: number): Promise<boolean> {
	const ci = progressOf(number).ci!;
	const run = await runOf(ci);
	if (!run || run.status === "completed") return false;
	// For the chain a run that was stopped is CI itself that fails, and it starts that again once.
	saveProgress(number, { ci: { ...ci, retried: undefined } });
	await stopRun(run.databaseId);
	startStep(number, "CI");
	await triedAgain(number, "CI", overTimeText("CI", longestMinutes(root).CI));
	return true;
}

/** The look at the pull request runs again what was stopped. */
const pullRequestAgain = ({ tickets, since }: Standstill) =>
	withToMain(async () => {
		const now = readPullRequest(pullRequestFile);
		if (now?.state !== "checks" || now.since !== since) return true;
		const running = (await checksOf(BRANCH)).filter(({ bucket }) => bucket === "pending");
		if (!running.length) return false;
		for (const run of runsOf(running)) await stopRun(run);
		fs.writeFileSync(pullRequestFile, JSON.stringify(withStopped(now, running)));
		for (const number of tickets) await wentOnByItself(number, overTimeText("CI of the pull request to `main`", longestMinutes(root).CI));
		return true;
	});

/** Gives false when there is nothing that a script can do. */
async function tryAgain(one: Standstill, { tickets }: LineFacts): Promise<boolean> {
	if (one.triedAgain) return false;
	const [number] = one.tickets;
	if (one.why === "nothing runs") {
		if (one.step === "refine") return refineAgain(one.tickets);
		return stepAgain(number, one.step as TimedStep, tickets.find((ticket) => ticket.number === number)!.status);
	}
	if (one.step !== "CI") return false;
	return progressOf(number).ci ? ciAgain(number) : pullRequestAgain(one);
}

async function giveBriefs(overdue: Standstill[], { tickets, pullRequest }: LineFacts): Promise<void> {
	const waiting = overdue.map(({ tickets: [number] }) => tickets.find((ticket) => ticket.number === number)!);
	const isInReview = waiting.some(({ status }) => status === "Review");
	// Without a pull request the board shows what is in Review.
	const pullRequestLink = (isInReview && (await pullRequestOf(BRANCH))?.url) || boardLink;
	const facts = { questionOf: (number: number) => progressOf(number).question, pullRequest, pullRequestLink };
	for (const { kind, text, tickets: numbers, link } of overdueNews(waiting, facts)) tell(kind, text, numbers, { link });
}

async function look(): Promise<void> {
	const [waiting, tickets] = await Promise.all([waitingTickets(), openTickets()]);
	const said: Said[] = read(saidLog).split("\n").filter(Boolean).map((line) => JSON.parse(line));
	const facts: LineFacts = {
		tickets,
		waiting,
		us: project.agent,
		progressOf,
		writtenAt: (number) => writtenAt(path.join(logs, `${number}.json`)) ?? 0,
		isAlive,
		chainRuns: isTaken(lock),
		queue: readQueue(queueFile),
		pullRequest: readPullRequest(pullRequestFile),
		said,
		longestMinutes: longestMinutes(root),
		briefAfterMinutes: briefAfterMinutes(root),
		now: Date.now(),
	};
	const before: Seen = JSON.parse(read(seenFile) || "{}");
	const { tell: due, seen } = toTell(before, standstills(facts), facts.now, facts.briefAfterMinutes);
	if (due.length) await checkAccount();
	const left: Standstill[] = [];
	for (const one of due) if (one.why !== "no brief" && !(await tryAgain(one, facts))) left.push(one);
	for (const one of left) {
		const name = logOf(one);
		tell("standstill", standstillText(one, facts, { name, lines: lastLines(name) }), one.tickets);
	}
	await giveBriefs(due.filter(({ why }) => why === "no brief"), facts);
	fs.writeFileSync(seenFile, JSON.stringify(seen));
	const lines = changedLines(facts);
	if (!lines.length) return;
	if (!due.length) await checkAccount();
	await writeLines(lines);
}

// Another window of pi looks right now.
if (!take(watchLock)) process.exit();
try {
	await look();
} finally {
	fs.rmSync(watchLock, { force: true });
}
