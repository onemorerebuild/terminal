// What the engine remembers: every ticket, and every run with what it cost.
import * as fs from "node:fs";
import * as path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { type Difficulty, memoryFile, type Result } from "./agreement.ts";

export type Ticket = {
	number: number;
	/** The text of the flow as it was when the ticket started. */
	flow: string;
	step: string;
	try: number;
	state: "runs" | "user" | "done";
	/** Why and since when it stands with the user. */
	why: string | null;
	since: string | null;
};

export type RunKey = { ticket: number; step: string; try: number };

/** `main_commit` is the commit of the main folder: the version of prompts and skills. */
export type Start = RunKey & { main_commit: string; difficulty?: Difficulty };

export type Run = RunKey & {
	starts: number;
	main_commit: string;
	started: string;
	ended: string | null;
	outcome: string | null;
	text: string | null;
	difficulty: Difficulty | null;
	model: string | null;
	input: number | null;
	output: number | null;
	cache_read: number | null;
	cache_write: number | null;
	cost: number | null;
	files_changed: number | null;
	lines_changed: number | null;
};

const TABLES = `
	CREATE TABLE IF NOT EXISTS tickets (
		number INTEGER PRIMARY KEY, flow TEXT NOT NULL, step TEXT NOT NULL, try INTEGER NOT NULL,
		state TEXT NOT NULL, why TEXT, since TEXT
	) STRICT;
	CREATE TABLE IF NOT EXISTS runs (
		ticket INTEGER NOT NULL, step TEXT NOT NULL, try INTEGER NOT NULL, starts INTEGER NOT NULL,
		main_commit TEXT NOT NULL, started TEXT NOT NULL, ended TEXT, outcome TEXT, text TEXT,
		difficulty TEXT, model TEXT, input INTEGER, output INTEGER, cache_read INTEGER, cache_write INTEGER,
		cost REAL, files_changed INTEGER, lines_changed INTEGER,
		UNIQUE (ticket, step, try)
	) STRICT;
`;

const now = () => new Date().toISOString();

export function openMemory(file = memoryFile()) {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const database = new DatabaseSync(file, { timeout: 5000 });
	// With a write-ahead log a reader does not wait for a writer.
	database.exec("PRAGMA journal_mode = WAL");
	database.exec(TABLES);

	const changeOne = (what: string, sql: string, ...values: SQLInputValue[]) => {
		if (database.prepare(sql).run(...values).changes === 0) throw new Error(`${file} has no ${what}`);
	};
	const changeTicket = (number: number, set: string, ...values: SQLInputValue[]) =>
		changeOne(`ticket ${number}`, `UPDATE tickets SET ${set} WHERE number = ?`, ...values, number);
	const changeRun = (run: RunKey, set: string, ...values: SQLInputValue[]) =>
		changeOne(
			`run of ticket ${run.ticket}, step ${run.step}, try ${run.try}`,
			`UPDATE runs SET ${set} WHERE ticket = ? AND step = ? AND try = ?`,
			...values,
			run.ticket,
			run.step,
			run.try,
		);

	return {
		addTicket(number: number, flow: string, step: string) {
			database.prepare("INSERT INTO tickets (number, flow, step, try, state) VALUES (?, ?, ?, 1, 'runs')").run(number, flow, step);
		},
		moveTicket(number: number, step: string, attempt: number) {
			changeTicket(number, "step = ?, try = ?, state = 'runs', why = NULL, since = NULL", step, attempt);
		},
		giveToUser(number: number, why: string) {
			changeTicket(number, "state = 'user', why = ?, since = ?", why, now());
		},
		finishTicket(number: number) {
			changeTicket(number, "state = 'done', why = NULL, since = NULL");
		},
		tickets(): Ticket[] {
			return database.prepare("SELECT * FROM tickets ORDER BY number").all().map((row) => ({ ...row }) as Ticket);
		},

		startRun(run: Start) {
			database
				.prepare("INSERT INTO runs (ticket, step, try, starts, main_commit, started, difficulty) VALUES (?, ?, ?, 1, ?, ?, ?)")
				.run(run.ticket, run.step, run.try, run.main_commit, now(), run.difficulty ?? null);
		},
		/** The row tells about the last start. */
		startAgain(run: Start) {
			changeRun(run, "starts = starts + 1, main_commit = ?, started = ?, ended = NULL, outcome = NULL, text = NULL", run.main_commit, now());
		},
		endRun(run: RunKey, { outcome, text, usage }: Result) {
			changeRun(
				run,
				"ended = ?, outcome = ?, text = ?, model = ?, input = ?, output = ?, cache_read = ?, cache_write = ?, cost = ?, files_changed = ?, lines_changed = ?",
				now(),
				outcome,
				text,
				usage?.model ?? null,
				usage?.tokens.input ?? null,
				usage?.tokens.output ?? null,
				usage?.tokens.cache_read ?? null,
				usage?.tokens.cache_write ?? null,
				usage?.cost ?? null,
				usage?.files_changed ?? null,
				usage?.lines_changed ?? null,
			);
		},
		/** In the order of their first start. Without a number those of all tickets. */
		runs(number?: number): Run[] {
			const rows = database.prepare("SELECT * FROM runs WHERE ticket = coalesce(?, ticket) ORDER BY rowid").all(number ?? null);
			return rows.map((row) => ({ ...row }) as Run);
		},

		close() {
			database.close();
		},
	};
}

const dollars = (cost: number) => `$${cost.toFixed(4)}`;

function describeRun(run: Run) {
	const lines = [
		`#${run.ticket} ${run.step}, try ${run.try}, started ${run.starts}x: ${run.outcome ?? "not ended"}`,
		`  ${run.started} to ${run.ended ?? "now"}, commit ${run.main_commit}`,
	];
	if (run.model !== null) {
		lines.push(
			`  ${run.model}, ${run.difficulty}, ${dollars(run.cost ?? 0)}, ${run.files_changed} files, ${run.lines_changed} lines`,
			`  tokens: ${run.input} in, ${run.output} out, ${run.cache_read} read from cache, ${run.cache_write} written to cache`,
		);
	}
	if (run.text) lines.push(`  ${run.text.replaceAll("\n", "\n  ")}`);
	return lines.join("\n");
}

export function report(runs: Run[]) {
	const total = runs.reduce((sum, run) => sum + (run.cost ?? 0), 0);
	return [...runs.map(describeRun), `Total cost: ${dollars(total)}`].join("\n");
}

if (import.meta.main) {
	const [argument] = process.argv.slice(2);
	if (argument !== undefined && !/^\d+$/.test(argument)) throw new Error(`Not the number of a ticket: ${argument}`);
	const memory = openMemory();
	console.log(report(memory.runs(argument === undefined ? undefined : Number(argument))));
	memory.close();
}
