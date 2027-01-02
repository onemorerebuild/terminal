// The engine: lets every ticket in the column go on with its flow, also after a restart.
import * as fs from "node:fs";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as pause } from "node:timers/promises";
import { git } from "../.pi/extensions/tickets/github.ts";
import { engineFolder, type Flow, jobFile, runFolder, scriptFile, type Step, type Ticket as BoardTicket, unitName, WAIT } from "./agreement.ts";
import * as board from "./board.ts";
import { decide, nextTry, placedAt, type Place, placeOf, whyNotStart } from "./decide.ts";
import { readFlow, type ReadFlow } from "./flow.ts";
import { jobOf } from "./job.ts";
import { type Memory, type Note, openMemory, type Run, type RunKey, type Ticket } from "./memory.ts";
import { statusText } from "./status.ts";
import * as units from "./units.ts";

const USE = `Use: node engine/main.ts <flow>
     node engine/main.ts status
     node engine/main.ts again <ticket> "<answer>"`;
const SECONDS_WITHOUT_FLOW = 60;
const SECONDS_BETWEEN_ENDS = 1;

const folderOf = ({ ticket, step, try: attempt }: RunKey) => runFolder(ticket, step, attempt);
const unitOf = (run: Run): units.Run => ({ unit: unitName(run.ticket, run.step, run.try), folder: folderOf(run), start: run.starts });
const programOf = (step: Step) => ("script" in step ? scriptFile(step.script) : path.join(import.meta.dirname, "agent.ts"));
const keyOf = ({ number, step, try: attempt }: Ticket): RunKey => ({ ticket: number, step, try: attempt });
const flowOf = (ticket: Ticket): Flow => JSON.parse(ticket.flow);
const running = (memory: Memory) => memory.runs().filter(({ ended }) => ended === null);

/** What a program said says more than that it failed. */
const reasonOf = (error: unknown) => (error as { stderr?: string }).stderr?.trim() || (error as Error).message;

function readFlowFile(file: string): ReadFlow {
	try {
		return readFlow(fs.readFileSync(file, "utf8"));
	} catch (error) {
		return { mistakes: [reasonOf(error)] };
	}
}

/** One ticket that goes wrong stops no others. */
async function noted(ticket: number, work: () => Promise<string | undefined>): Promise<Note[]> {
	let text: string | undefined;
	try {
		text = await work();
	} catch (error) {
		console.error(`#${ticket}:`, error);
		text = `went wrong, and is tried again. ${reasonOf(error)}`;
	}
	return text ? [{ ticket, since: null, text }] : [];
}

async function takeResult(memory: Memory, run: Run): Promise<undefined> {
	const now = await units.look(unitOf(run));
	if (now.state === "not started") memory.undoStart(run);
	if (now.state === "gone") memory.loseRun(run);
	if (now.state !== "ended") return;
	const { outcome, text } = now.result;
	memory.endRun(run, now.result);
	if (outcome === WAIT && text.trim()) await board.comment(run.ticket, run.step, run.try, text);
}

async function startUnit(memory: Memory, ticket: Ticket): Promise<void> {
	const run = memory.runs(ticket.number).find((run) => run.step === ticket.step && run.try === ticket.try)!;
	await units.start(unitOf(run), programOf(flowOf(ticket).steps[ticket.step]));
}

async function startFirst(memory: Memory, ticket: Ticket, now: BoardTicket): Promise<void> {
	const key = keyOf(ticket);
	const step = flowOf(ticket).steps[ticket.step];
	const folder = folderOf(key);
	units.prepare(folder);
	fs.writeFileSync(jobFile(folder), JSON.stringify(jobOf(ticket, now, flowOf(ticket), memory.runs(ticket.number))));
	// Remembered first: after a kill in between it is not started, and its unit is known when it is.
	memory.startRun({ ...key, main_commit: await git("rev-parse", "HEAD"), ...("agent" in step && { difficulty: now.difficulty }) });
	await startUnit(memory, ticket);
}

async function startAgain(memory: Memory, ticket: Ticket): Promise<void> {
	const key = keyOf(ticket);
	memory.startAgain({ ...key, main_commit: await git("rev-parse", "HEAD") });
	await startUnit(memory, ticket);
}

async function giveToUser(memory: Memory, { number, step, try: attempt }: Ticket, why: string, place: Place, column: string): Promise<void> {
	const goOn = `To let it go on, drag the ticket out of the column \`${column}\` and back, or answer with \`devenv shell -- node engine/main.ts again ${number} "<answer>"\`.`;
	// Said first: after a kill in between it is not said twice, and never forgotten.
	await board.comment(number, step, attempt, `${why.trim()}\n\n${goOn}`);
	memory.giveToUser(number, why, placedAt(place));
}

/** Gives what the ticket waits for, when it stands still for a reason outside its flow. */
async function follow(memory: Memory, number: number, place: Place, column: string, isRegularLook: boolean): Promise<string | undefined> {
	for (;;) {
		const ticket = memory.tickets().find((ticket) => ticket.number === number)!;
		const runs = memory.runs(number);
		const decision = decide(ticket, flowOf(ticket), runs, place, isRegularLook);
		switch (decision.do) {
			case "nothing":
				return decision.because && `waits for ${decision.because}`;
			case "start":
				return void (await startFirst(memory, ticket, (place as { ticket: BoardTicket }).ticket));
			case "start again":
				return void (await startAgain(memory, ticket));
			case "give to user":
				return void (await giveToUser(memory, ticket, decision.why, place, column));
			case "finish":
				return void memory.finishTicket(number);
			case "go on":
				memory.letGoOn(number, nextTry(runs, ticket.step), "");
				break;
			case "move":
				memory.moveTicket(number, decision.to, nextTry(runs, decision.to));
		}
	}
}

/** Gives the tickets that can not be built. */
function addNew(memory: Memory, inColumn: board.InColumn[], flow: Flow): Note[] {
	const known = new Set(memory.tickets().map(({ number }) => number));
	return inColumn.filter(({ number }) => !known.has(number)).flatMap((placed) => {
		if ("refused" in placed) return [{ ticket: placed.number, since: placed.since, text: `waits for ${whyNotStart(placed)}` }];
		memory.addTicket(placed.number, placed.ticket.title, JSON.stringify(flow), Object.keys(flow.steps)[0]);
		return [];
	});
}

async function lookOnce(memory: Memory, read: ReadFlow, column: string | undefined, isRegularLook: boolean): Promise<Note[]> {
	const about = (text: string): Note => ({ ticket: null, since: null, text });
	const notes = "flow" in read ? [] : [about(`The flow is wrong, so no new ticket starts:\n${read.mistakes.join("\n")}`)];
	// Before the board is asked, so that a ticket that was closed while this ran does not go on.
	const taken = await Promise.all(running(memory).map((run) => noted(run.ticket, () => takeResult(memory, run))));
	notes.push(...taken.flat());
	if (column === undefined) return notes;

	let looked: Awaited<ReturnType<typeof board.look>>;
	try {
		looked = await board.look(column, memory.tickets().filter(({ state }) => state !== "done").map(({ number }) => number));
	} catch (error) {
		console.error(error);
		return [...notes, about(`GitHub gives no answer, so nothing new starts. ${reasonOf(error)}`)];
	}
	if ("flow" in read) notes.push(...addNew(memory, looked.inColumn, read.flow));
	const followed = await Promise.all(
		memory.tickets().map(({ number }) => noted(number, () => follow(memory, number, placeOf(number, looked), column, isRegularLook))),
	);
	return [...notes, ...followed.flat()];
}

/** Waits until it is time or until a run ends, and gives whether it is time. */
async function isTime(memory: Memory, next: number): Promise<boolean> {
	const runs = running(memory).map(unitOf);
	// The next regular look starts what is not started, and tells why a run can not be asked.
	const hasEnded = (run: units.Run) => units.look(run).then(({ state }) => state === "ended" || state === "gone", () => false);
	while (Date.now() < next) {
		if ((await Promise.all(runs.map(hasEnded))).includes(true)) return false;
		await pause(Math.min(SECONDS_BETWEEN_ENDS * 1000, Math.max(0, next - Date.now())));
	}
	return true;
}

/** The lock goes with the process, however that ends. */
function becomeOnlyEngine(): DatabaseSync {
	const lock = new DatabaseSync(path.join(engineFolder(), "engine.lock"));
	try {
		lock.exec("BEGIN EXCLUSIVE");
	} catch (error) {
		const LOCKED = 5;
		if ((error as { errcode?: number }).errcode !== LOCKED) throw error;
		console.error("The engine runs already.");
		process.exit(1);
	}
	return lock;
}

async function runEngine(memory: Memory, file: string): Promise<void> {
	using _lock = becomeOnlyEngine();
	for (let isRegularLook = true, next = 0; ; isRegularLook = await isTime(memory, next)) {
		const read = readFlowFile(file);
		// With a wrong flow the tickets that are there go on, with what they know.
		const last = memory.tickets().at(-1);
		const flow = "flow" in read ? read.flow : last && flowOf(last);
		if (isRegularLook) next = Date.now() + (flow?.look_every_seconds ?? SECONDS_WITHOUT_FLOW) * 1000;
		memory.writeNotes(await lookOnce(memory, read, flow?.column, isRegularLook));
	}
}

function again(memory: Memory, number: number, answer: string): void {
	const ticket = memory.tickets().find((ticket) => ticket.number === number);
	if (!ticket || !memory.letGoOn(number, nextTry(memory.runs(number), ticket.step), answer)) {
		console.error(`#${number} does not wait for you.`);
		process.exitCode = 1;
	} else console.log(`#${number} may try ${ticket.step} once more.`);
}

const [first, number, answer = ""] = process.argv.slice(2);
if (!first || (first === "again" && !number)) {
	console.error(USE);
	process.exit(1);
}
const memory = openMemory();
if (first === "status") console.log(statusText(memory));
else if (first === "again") again(memory, Number(number), answer);
else await runEngine(memory, first);
