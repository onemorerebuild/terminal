// Which work runs at the same time, and what has to wait for each other.
import type { Job, News, Ticket } from "./rules.ts";

export type Round = {
	refine: () => Promise<void>;
	plan: () => Promise<void>;
	tickets: () => Promise<Pick<Ticket, "number" | "status">[]>;
	tell: (kind: News["kind"], text: string, tickets?: number[]) => void;
	refineLog: string;
};

const named = (numbers: number[]) => numbers.map((number) => `#${number}`).join(", ");

/** The refiner, then the planner, and only then the user hears that there is something to read. */
export async function runRound(numbers: number[], { refine, plan, tickets, tell, refineLog }: Round): Promise<void> {
	const inColumn = async (column: string) =>
		(await tickets()).filter(({ number, status }) => status === column && numbers.includes(number)).map(({ number }) => number);
	try {
		await refine();
		const left = await inColumn("Next");
		if (left.length) throw new Error(`${named(left)} did not get to Refined`);
	} catch (error) {
		console.error(error);
		// No tickets, so that it stays in the queue until the user heard it.
		tell("stopped", `The refiner stopped: ${(error as Error).message}. The rest goes along with the next round, see ${refineLog}.`);
	}
	if (!(await inColumn("Refined")).length) return;
	try {
		await plan();
	} catch (error) {
		console.error(error);
		tell("stopped", `The planner stopped: ${(error as Error).message}. The order is not checked.`);
	}
	const ready = await inColumn("Refined");
	if (ready.length) tell("approve", `Ready to read in Refined: ${named(ready)}`, ready);
}

/** Starts what is due and looks again when something ends, until nothing runs and nothing is due. A job never throws. */
export async function keepBusy(due: (busy: number[]) => Promise<Job[]>, run: (job: Job) => Promise<void>, lookAgain: number): Promise<void> {
	const running = new Map<number, Promise<unknown>>();
	while (true) {
		for (const job of await due([...running.keys()])) running.set(job.number, run(job).finally(() => running.delete(job.number)));
		if (!running.size) return;
		let clock: NodeJS.Timeout | undefined;
		await Promise.race([...running.values(), new Promise((done) => (clock = setTimeout(done, lookAgain)))]);
		clearTimeout(clock);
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
