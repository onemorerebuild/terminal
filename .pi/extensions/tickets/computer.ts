// How much the whole computer has to do. Nothing else limits how many agents work at the same time.
import * as os from "node:os";
import { setTimeout as wait } from "node:timers/promises";
import { root } from "./github.ts";
import { tooMuch } from "./templates.ts";

const MEASURED_OVER = 500;

function processorTime(): { idle: number; all: number } {
	const times = os.cpus().map((cpu) => cpu.times);
	const sum = (numbers: number[]) => numbers.reduce((total, one) => total + one, 0);
	return { idle: sum(times.map(({ idle }) => idle)), all: sum(times.flatMap((time) => Object.values(time))) };
}

/** In percent. */
async function processorUse(): Promise<number> {
	const before = processorTime();
	await wait(MEASURED_OVER);
	const after = processorTime();
	return 100 * (1 - (after.idle - before.idle) / (after.all - before.all));
}

const memoryUse = () => 100 * (1 - os.freemem() / os.totalmem());

/** Measures until the computer does not have too much to do, and then comes back at once. */
export async function roomForAgent(): Promise<void> {
	let isTooMuch: boolean;
	do {
		const processor = await processorUse();
		const { cpuPercent, memoryPercent } = tooMuch(root);
		isTooMuch = processor > cpuPercent || memoryUse() > memoryPercent;
	} while (isTooMuch);
}
