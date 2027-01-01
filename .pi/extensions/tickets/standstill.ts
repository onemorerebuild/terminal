// What stands still: a step over its longest time, work that nothing runs for, and what waits for the user without a brief.
import type { OpenPullRequest } from "./pull-request.ts";
import { isForBrief, type Queue } from "./queue.ts";
import { aliveRefiners, refinerOf } from "./refiners.ts";
import { nextJobs, type Ticket, type WaitingKind } from "./rules.ts";

export type TimedStep = "build" | "review" | "CI" | "refine";
/** `waits`: there is no room for its agent yet, see computer.ts. */
export type Running = { step: TimedStep; since: number; pid: number; waits?: true };
type Waits = "approve" | "merge" | "answer";

export type Standstill = {
	/** The same standstill has the same key. */
	key: string;
	tickets: number[];
	step: TimedStep | Waits;
	why: "over time" | "nothing runs" | "no brief";
	/** Without it, it stands still since it was first seen. */
	since?: number;
	triedAgain?: boolean;
};

/** A message to the user, as the queue wrote it down when it was finished. */
export type Said = { at: string; kind: string; tickets: number[] };

export type Facts = {
	tickets: Ticket[];
	/** In the order of the board. */
	waiting: Ticket[];
	us: string;
	progressOf: (number: number) => { running?: Running; ci?: unknown; agent?: number; triedAgain?: TimedStep[] };
	/** When something was last written about the ticket, 0 when never. */
	writtenAt: (number: number) => number;
	isAlive: (pid: number) => boolean;
	chainRuns: boolean;
	queue: Queue;
	/** Without it, what is in Review can be merged. */
	pullRequest?: Pick<OpenPullRequest, "state" | "since" | "triedAgain">;
	said: Said[];
	longestMinutes: Record<TimedStep, number>;
	briefAfterMinutes: number;
	now: number;
};

const MINUTE = 60_000;

export const runningOf = ({ progressOf, isAlive, chainRuns }: Pick<Facts, "progressOf" | "isAlive" | "chainRuns">, number: number): Running | undefined => {
	const { running } = progressOf(number);
	// Any chain can take over a wait for CI, an agent is lost with the one that started it.
	if (running && (running.step === "CI" ? chainRuns : isAlive(running.pid))) return running;
};

const isOver = ({ longestMinutes, now }: Facts, step: TimedStep, since: number) => now - since > longestMinutes[step] * MINUTE;

const wasTriedAgain = ({ progressOf }: Facts, number: number, step: TimedStep) => !!progressOf(number).triedAgain?.includes(step);

/** The script that started an agent stops it the first time that it is over its time, and lets it go on. */
function isStoppedByItsScript(facts: Facts, number: number, step: TimedStep): boolean {
	return step !== "CI" && facts.progressOf(number).agent !== undefined && !wasTriedAgain(facts, number, step);
}

const inColumn = ({ tickets }: Facts, column: string) => tickets.filter(({ status }) => status === column);

function overTime(facts: Facts): Standstill[] {
	const found: Standstill[] = facts.tickets.flatMap(({ number }) => {
		const running = runningOf(facts, number);
		if (!running || running.waits || !isOver(facts, running.step, running.since) || isStoppedByItsScript(facts, number, running.step)) return [];
		const { step, since } = running;
		return [{ key: `${number} ${step} ${since}`, tickets: [number], step, why: "over time" as const, since, triedAgain: wasTriedAgain(facts, number, step) }];
	});
	const { pullRequest } = facts;
	const inReview = inColumn(facts, "Review").map(({ number }) => number);
	if (inReview.length && pullRequest?.state === "checks" && isOver(facts, "CI", pullRequest.since))
		found.push({ key: `pull request CI ${pullRequest.since}`, tickets: inReview, step: "CI", why: "over time", since: pullRequest.since, triedAgain: pullRequest.triedAgain });
	const inNext = inColumn(facts, "Next").map(({ number }) => number);
	for (const { pid, tickets, since, triedAgain } of aliveRefiners(facts.queue, facts.isAlive))
		// Its script stops it the first time.
		if (since !== undefined && isOver(facts, "refine", since) && triedAgain)
			found.push({ key: `refine ${pid} ${since}`, tickets: inNext.filter((number) => tickets.includes(number)), step: "refine", why: "over time", since, triedAgain });
	return found;
}

/** What was tried again is a new standstill when still nothing runs. */
const nothingRuns = (step: TimedStep, triedAgain: boolean, number?: number) => [number, "nothing", step, triedAgain && "again"].filter(Boolean).join(" ");

function notStarted(facts: Facts): Standstill[] {
	const { tickets, waiting, us, progressOf } = facts;
	const due = nextJobs(waiting, tickets, us, []).map(({ number }) => ({ number, step: progressOf(number).running?.step ?? "build" }));
	const halfway = tickets
		.filter(({ status, built, bringsMain, isFeature }) => (status === "Checking" && (!built || bringsMain)) || (status === "Building" && !isFeature))
		.map(({ number, status }) => {
			const { running, ci } = progressOf(number);
			const guessed: TimedStep = status === "Building" ? "build" : ci ? "CI" : "review";
			return { number, step: running?.step ?? guessed };
		});
	const all = new Map([...due, ...halfway].map((one) => [one.number, one.step]));
	return [...all]
		.filter(([number]) => !runningOf(facts, number))
		.map(([number, step]) => {
			const triedAgain = wasTriedAgain(facts, number, step);
			return { key: nothingRuns(step, triedAgain, number), tickets: [number], step, why: "nothing runs", since: progressOf(number).running?.since, triedAgain };
		});
}

function notRefined(facts: Facts): Standstill[] {
	const next = inColumn(facts, "Next").map(({ number }) => number).filter((number) => !refinerOf(facts.queue, number, facts.isAlive));
	return [false, true].flatMap((triedAgain) => {
		const tickets = next.filter((number) => wasTriedAgain(facts, number, "refine") === triedAgain);
		return tickets.length ? [{ key: nothingRuns("refine", triedAgain), tickets, step: "refine" as const, why: "nothing runs" as const, triedAgain }] : [];
	});
}

const FOR_THE_USER: Record<string, { step: Waits; kinds: WaitingKind[] }> = {
	Refined: { step: "approve", kinds: ["approve", "refining", "question"] },
	Review: { step: "merge", kinds: ["test", "stopped"] },
	Stopped: { step: "answer", kinds: ["stopped", "question"] },
};

/** What is on the board for the user to do, if they heard it or not. */
export function waitsForUser({ status }: Pick<Ticket, "status">, pullRequest?: Pick<OpenPullRequest, "state">): boolean {
	const canNotMergeYet = status === "Review" && (pullRequest?.state === "checks" || pullRequest?.state === "collides");
	return status in FOR_THE_USER && !canNotMergeYet;
}

function isHeard({ queue, said, writtenAt }: Facts, number: number, kinds: string[]): boolean {
	const about = ({ kind, tickets }: Pick<Said, "kind" | "tickets">) => kinds.includes(kind) && tickets.includes(number);
	// What was said before the last change was about something else.
	const saidSince = said.some((one) => about(one) && Date.parse(one.at) >= writtenAt(number));
	// What the host has, it may keep to itself. What becomes a brief by itself is coming.
	return saidSince || queue.items.some((item) => isForBrief(item) && about(item));
}

function noBrief(facts: Facts): Standstill[] {
	return facts.tickets.filter((ticket) => waitsForUser(ticket, facts.pullRequest)).flatMap(({ number, status }) => {
		const waits = FOR_THE_USER[status];
		// The refiner tells what is Refined only at the end of its round.
		const isStillComing = status === "Refined" && aliveRefiners(facts.queue, facts.isAlive).some(({ tickets }) => tickets.includes(number));
		if (isStillComing || runningOf(facts, number) || isHeard(facts, number, waits.kinds)) return [];
		return [{ key: `${number} ${status}`, tickets: [number], step: waits.step, why: "no brief" as const }];
	});
}

export const standstills = (facts: Facts): Standstill[] => [...overTime(facts), ...notStarted(facts), ...notRefined(facts), ...noBrief(facts)];

/** What was seen at the last look, by the key of the standstill. */
export type Seen = Record<string, { first: number; told?: boolean }>;

// A little less than the minute between two looks. Two windows can look right after each other.
const SECOND_LOOK = 45_000;

/** What is more than the moment between two steps. */
export const lasting = (seen: Seen, found: Standstill[], now: number): Standstill[] =>
	found.filter(({ key, why }) => why === "over time" || (why === "nothing runs" && !!seen[key] && now - seen[key].first >= SECOND_LOOK));

/** Each standstill is given once. Between two steps nothing runs for a moment, so only a step over time is given at the first look. */
export function toTell(seen: Seen, found: Standstill[], now: number, briefAfterMinutes: number): { tell: Standstill[]; seen: Seen } {
	const waitOf: Record<Standstill["why"], number> = { "over time": 0, "nothing runs": SECOND_LOOK, "no brief": briefAfterMinutes * MINUTE };
	const next: Seen = {};
	const tell: Standstill[] = [];
	for (const one of found) {
		const before = seen[one.key] ?? { first: now };
		const isDue = !before.told && now - before.first >= waitOf[one.why];
		if (isDue) tell.push({ ...one, since: one.since ?? before.first });
		next[one.key] = isDue ? { ...before, told: true } : before;
	}
	return { tell, seen: next };
}

/** What a script did with a step that was over its longest time. */
export const overTimeText = (who: string, minutes: number) => `${who} took longer than its ${minutes} minutes, and was stopped and started again.`;

export function standstillText({ tickets, step, why, since, triedAgain }: Standstill, { longestMinutes, now }: Pick<Facts, "longestMinutes" | "now">, log: { name: string; lines: string }): string {
	const who = tickets.length ? tickets.map((number) => `#${number}`).join(", ") : "The refiner";
	const because = {
		"over time": `longer than its ${longestMinutes[step as TimedStep]}`,
		"nothing runs": "and nothing runs for it",
	}[why as Exclude<Standstill["why"], "no brief">];
	const head = `${who} stands still: ${step}, ${Math.floor((now - since!) / MINUTE)} minutes, ${because}.${triedAgain ? " It was tried again." : ""}`;
	return log.lines ? `${head}\nThe last lines of ${log.name}:\n${log.lines}` : `${head}\n${log.name} is empty.`;
}
