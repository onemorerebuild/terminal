// One look for what stands still and for the lines of the board, without a model. Runs on its own, a window of pi starts it every minute.
import * as fs from "node:fs";
import * as path from "node:path";
import { checkAccount, isAlive, isTaken, lock, logs, openTickets, progressOf, project, pullRequestFile, queueFile, refineLock, root, saidLog, take, tell, waitingTickets, watchLock, writeLines } from "./github.ts";
import { changedLines, type LineFacts } from "./board-line.ts";
import { readPullRequest } from "./pull-request.ts";
import { readQueue } from "./queue.ts";
import { type Said, type Seen, type Standstill, standstills, standstillText, toTell } from "./standstill.ts";
import { agentsAtOnce, longestMinutes, refineAfterMinutes } from "./templates.ts";

const LAST_LINES = 10;
const LINE_CHARACTERS = 300;

const seenFile = path.join(logs, "standstills.json");

const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
const writtenAt = (file: string) => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs;

const newestRound = () => fs.readdirSync(logs).filter((name) => /^refine-\d+\.log$/.test(name)).sort().at(-1) ?? "refine.log";

/** The log of the agent that is too long at it, else the one of the script. */
function logOf({ tickets: [number], step, why }: Standstill): string {
	if (step === "refine") return newestRound();
	if (why === "over time" && (step === "build" || step === "review")) return `${progressOf(number)[step]}.log`;
	// What waits for CI without this waits for the checks of the pull request.
	if (why === "over time" && step === "CI" && !progressOf(number).ci) return "to-main.log";
	return "chain.log";
}

function lastLines(name: string): string {
	const lines = read(path.join(logs, name)).trimEnd().split("\n");
	return lines.slice(-LAST_LINES).map((line) => line.slice(0, LINE_CHARACTERS)).join("\n");
}

async function look(): Promise<void> {
	const [waiting, tickets] = await Promise.all([waitingTickets(), openTickets()]);
	const said: Said[] = read(saidLog).split("\n").filter(Boolean).map((line) => JSON.parse(line));
	const facts: LineFacts = {
		tickets,
		waiting,
		us: project.agent,
		atOnce: agentsAtOnce(root),
		progressOf,
		writtenAt: (number) => writtenAt(path.join(logs, `${number}.json`)) ?? 0,
		isAlive,
		chainRuns: isTaken(lock),
		refiningSince: isTaken(refineLock) ? writtenAt(refineLock) : undefined,
		queue: readQueue(queueFile),
		pullRequest: readPullRequest(pullRequestFile),
		said,
		longestMinutes: longestMinutes(root),
		refineAfterMinutes: refineAfterMinutes(root),
		now: Date.now(),
	};
	const before: Seen = JSON.parse(read(seenFile) || "{}");
	const { tell: due, seen } = toTell(before, standstills(facts), facts.now);
	for (const one of due) {
		const name = logOf(one);
		tell("standstill", standstillText(one, facts, { name, lines: lastLines(name) }), one.tickets);
	}
	fs.writeFileSync(seenFile, JSON.stringify(seen));
	const lines = changedLines(facts);
	if (!lines.length) return;
	await checkAccount();
	await writeLines(lines);
}

// Another window of pi looks right now.
if (!take(watchLock)) process.exit();
try {
	await look();
} finally {
	fs.rmSync(watchLock, { force: true });
}
