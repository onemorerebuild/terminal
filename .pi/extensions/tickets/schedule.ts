// Which work runs at the same time, and what has to wait for each other.
import { type Checked, hasQuestion, type Job, type News, questionText, type Ticket } from "./rules.ts";

export type RoundTicket = Pick<Ticket, "number" | "title" | "status"> & { body: string };

export type Round = {
	refine: () => Promise<void>;
	check: (tickets: RoundTicket[]) => Promise<void>;
	/** What the last check found, nothing when the checker did not get to the ticket. */
	pointsOf: (number: number) => string[] | undefined;
	repair: (found: Checked[]) => Promise<void>;
	sayOpen: (open: Checked) => Promise<void>;
	/** `fresh` are the tickets that are new in Refined, each needs its place. */
	plan: (fresh: number[]) => Promise<void>;
	/** The tickets of this round, also what the refiner made itself. */
	workedOn: () => number[];
	tickets: () => Promise<RoundTicket[]>;
	tell: (kind: News["kind"], text: string, tickets?: number[]) => void;
	askApproval: (heading: string, numbers: number[]) => Promise<string>;
	refineLog: string;
};

const named = (numbers: number[]) => numbers.map((number) => `#${number}`).join(", ");
const numbersOf = (tickets: { number: number }[]) => tickets.map(({ number }) => number);

/** Gives the tickets in which something was found. */
async function look(tickets: RoundTicket[], { check, pointsOf, tell }: Round): Promise<Checked[]> {
	if (!tickets.length) return [];
	let why = "The checker said nothing about them.";
	try {
		await check(tickets);
	} catch (error) {
		console.error(error);
		why = `The checker stopped: ${(error as Error).message}.`;
	}
	const checked = numbersOf(tickets).map((number) => ({ number, points: pointsOf(number) }));
	const missed = checked.filter(({ points }) => !points);
	if (missed.length) tell("stopped", `Not checked: ${named(numbersOf(missed))}. ${why}`);
	return checked.flatMap(({ number, points }) => (points?.length ? [{ number, points }] : []));
}

/** What the checker finds goes back to the refiner once. Gives what is still open after that. */
async function checkAndRepair(toRead: () => Promise<RoundTicket[]>, round: Round): Promise<Checked[]> {
	const first = await toRead();
	const found = await look(first, round);
	if (!found.length) return [];
	try {
		await round.repair(found);
	} catch (error) {
		console.error(error);
		round.tell("stopped", `The refiner stopped while it repaired ${named(numbersOf(found))}: ${(error as Error).message}.`);
	}
	// The repair can also have made new tickets.
	const isFine = (number: number) => numbersOf(first).includes(number) && !numbersOf(found).includes(number);
	return look((await toRead()).filter(({ number }) => !isFine(number)), round);
}

/** The refiner, the checker, then the planner, and only then the user hears that there is something to read. */
export async function runRound(numbers: number[], round: Round): Promise<void> {
	const { refine, plan, sayOpen, workedOn, tickets, tell, askApproval, refineLog } = round;
	const inColumn = async (column: string) => (await tickets()).filter(({ status }) => status === column);
	const before = await inColumn("Refined");
	const ownRefined = async () => (await inColumn("Refined")).filter(({ number }) => workedOn().includes(number));
	const toRead = async () => (await ownRefined()).filter(({ number }) => !numbersOf(before).includes(number));
	const tellQuestions = async () => {
		const isOld = ({ number, body }: RoundTicket) => before.some((old) => old.number === number && old.body === body);
		const asking = (await ownRefined()).filter((ticket) => hasQuestion(ticket.body) && !isOld(ticket));
		for (const { number } of asking) tell("refining", questionText(number), [number]);
	};
	let stopped = false;
	try {
		await refine();
		const left = numbersOf(await inColumn("Next")).filter((number) => numbers.includes(number));
		if (left.length) throw new Error(`${named(left)} did not get to Refined`);
	} catch (error) {
		stopped = true;
		console.error(error);
		// No tickets, so that it stays in the queue until the user heard it.
		tell("stopped", `The refiner stopped: ${(error as Error).message}. See ${refineLog}.`);
	}
	if (stopped && !(await toRead()).length) return tellQuestions();
	const open = await checkAndRepair(toRead, round);
	try {
		await plan(numbersOf(await toRead()));
	} catch (error) {
		console.error(error);
		tell("stopped", `The planner stopped: ${(error as Error).message}. The order is not checked.`);
	}
	// After the planner, which would send a ticket with an open point back to the refiner.
	for (const one of open) await sayOpen(one);
	await tellQuestions();
	const ready = numbersOf(await toRead());
	if (ready.length) tell("approve", await askApproval("Ready to read in Refined", ready), ready);
}

/** Starts what is due and looks again when something ends, until nothing runs, waits or is due. A job never throws. */
export async function keepBusy(due: (busy: number[]) => Promise<Job[]>, run: (job: Job) => Promise<void>, lookAgain: number, waits = () => false): Promise<void> {
	const running = new Map<number, Promise<unknown>>();
	while (true) {
		const busy = [...running.keys()];
		for (const job of await due(busy)) running.set(job.number, run(job).finally(() => running.delete(job.number)));
		if (!running.size && !waits()) {
			// What ended while it looked can have made something due.
			if (busy.length) continue;
			return;
		}
		let clock: NodeJS.Timeout | undefined;
		await Promise.race([...running.values(), new Promise((done) => (clock = setTimeout(done, lookAgain)))]);
		clearTimeout(clock);
	}
}

/** An agent that stopped halfway is started again once. */
export async function startAgainOnce(start: () => Promise<void>, stoppedHalfway: (error: unknown) => Promise<void>): Promise<void> {
	try {
		await start();
	} catch (error) {
		await stoppedHalfway(error);
		await start();
	}
}

/** Work with the same name runs one after another. */
export function oneAtATime() {
	const last = new Map<string, Promise<unknown>>();
	return <T>(name: string, work: () => Promise<T>): Promise<T> => {
		const next = (last.get(name) ?? Promise.resolve()).then(work);
		last.set(name, next.catch(() => {}));
		return next;
	};
}
