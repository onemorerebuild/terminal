// Which work runs at the same time, and what has to wait for each other.
import type { Job } from "./rules.ts";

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
