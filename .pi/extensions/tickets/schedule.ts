// Which work runs at the same time, and what has to wait for each other.
import type { Job, News, Ticket } from "./rules.ts";

export type Round = {
	refine: () => Promise<void>;
	plan: () => Promise<void>;
	/** The tickets of this round, also what the refiner made itself. */
	workedOn: () => number[];
	tickets: () => Promise<Pick<Ticket, "number" | "status">[]>;
	tell: (kind: News["kind"], text: string, tickets?: number[]) => void;
	askApproval: (heading: string, numbers: number[]) => Promise<string>;
	refineLog: string;
};

const named = (numbers: number[]) => numbers.map((number) => `#${number}`).join(", ");

/** The refiner, then the planner, and only then the user hears that there is something to read. */
export async function runRound(numbers: number[], { refine, plan, workedOn, tickets, tell, askApproval, refineLog }: Round): Promise<void> {
	const inColumn = async (column: string) => (await tickets()).filter(({ status }) => status === column).map(({ number }) => number);
	const before = await inColumn("Refined");
	const toRead = async () => (await inColumn("Refined")).filter((number) => workedOn().includes(number) && !before.includes(number));
	let stopped = false;
	try {
		await refine();
		const left = (await inColumn("Next")).filter((number) => numbers.includes(number));
		if (left.length) throw new Error(`${named(left)} did not get to Refined`);
	} catch (error) {
		stopped = true;
		console.error(error);
		// No tickets, so that it stays in the queue until the user heard it.
		tell("stopped", `The refiner stopped: ${(error as Error).message}. See ${refineLog}.`);
	}
	if (stopped && !(await toRead()).length) return;
	try {
		await plan();
	} catch (error) {
		console.error(error);
		tell("stopped", `The planner stopped: ${(error as Error).message}. The order is not checked.`);
	}
	const ready = await toRead();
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
