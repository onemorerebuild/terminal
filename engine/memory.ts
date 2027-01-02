// What the engine remembers: every ticket, and every run with what it cost.
import * as fs from "node:fs";
import * as path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { type Difficulty, memoryFile, type Result } from "./agreement.ts";

export type Ticket = {
	number: number;
	/** As it was when the ticket started, like the flow. */
	title: string;
	/** The text of the flow as it was when the ticket started. */
	flow: string;
	step: string;
	try: number;
	state: "runs" | "user" | "done";
	/** Why it stands with the user. */
	why: string | null;
	/** For a ticket with the user: when it was put in the column in which it stopped. It has none when it stopped outside. */
	placed: string | null;
	/** When it came to this try, to the user or to done. */
	since: string;
	/** Only when the user let it go on with this try, and empty when no answer was given. */
	answer: string | null;
};

/** Why something stands still. Without a ticket it is about the whole engine. */
export type Note = { ticket: number | null; since: string | null; text: string };

export type RunKey = { ticket: number; step: string; try: number };

/** `main_commit` is the commit of the main folder: the version of prompts and skills. */
export type Start = RunKey & { main_commit: string; difficulty?: Difficulty };

export type Run = RunKey & {
	starts: number;
	/** How often it was gone since it last had a result. */
	gone: number;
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
		number INTEGER PRIMARY KEY, title TEXT NOT NULL, flow TEXT NOT NULL, step TEXT NOT NULL, try INTEGER NOT NULL,
		state TEXT NOT NULL, why TEXT, placed TEXT, since TEXT NOT NULL, answer TEXT
	) STRICT;
	CREATE TABLE IF NOT EXISTS runs (
		ticket INTEGER NOT NULL, step TEXT NOT NULL, try INTEGER NOT NULL, starts INTEGER NOT NULL, gone INTEGER NOT NULL DEFAULT 0,
		main_commit TEXT NOT NULL, started TEXT NOT NULL, ended TEXT, outcome TEXT, text TEXT,
		difficulty TEXT, model TEXT, input INTEGER, output INTEGER, cache_read INTEGER, cache_write INTEGER,
		cost REAL, files_changed INTEGER, lines_changed INTEGER,
		UNIQUE (ticket, step, try)
	) STRICT;
	CREATE TABLE IF NOT EXISTS notes (ticket INTEGER, since TEXT, text TEXT NOT NULL) STRICT;
`;

export type Memory = ReturnType<typeof openMemory>;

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
		addTicket(number: number, title: string, flow: string, step: string) {
			database.prepare("INSERT INTO tickets (number, title, flow, step, try, state, since) VALUES (?, ?, ?, ?, 1, 'runs', ?)").run(number, title, flow, step, now());
		},
		moveTicket(number: number, step: string, attempt: number) {
			changeTicket(number, "step = ?, try = ?, state = 'runs', why = NULL, since = ?, answer = NULL", step, attempt, now());
		},
		/** Gives whether it stood with the user. */
		letGoOn(number: number, attempt: number, answer: string): boolean {
			const change = "UPDATE tickets SET try = ?, state = 'runs', why = NULL, placed = NULL, since = ?, answer = ? WHERE number = ? AND state = 'user'";
			return database.prepare(change).run(attempt, now(), answer, number).changes === 1;
		},
		giveToUser(number: number, why: string, placed: string | null) {
			changeTicket(number, "state = 'user', why = ?, placed = ?, since = ?", why, placed, now());
		},
		finishTicket(number: number) {
			changeTicket(number, "state = 'done', why = NULL, since = ?", now());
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
		/** The last start was only asked for, so it does not count. */
		undoStart(run: RunKey) {
			changeRun(run, "starts = starts - 1, ended = ?", now());
		},
		/** It stopped without a result. */
		loseRun(run: RunKey) {
			changeRun(run, "ended = ?, gone = gone + 1", now());
		},
		endRun(run: RunKey, { outcome, text, usage }: Result) {
			changeRun(
				run,
				"gone = 0, ended = ?, outcome = ?, text = ?, model = ?, input = ?, output = ?, cache_read = ?, cache_write = ?, cost = ?, files_changed = ?, lines_changed = ?",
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

		/** In place of those that were there. */
		writeNotes(notes: Note[]) {
			database.exec("BEGIN IMMEDIATE; DELETE FROM notes");
			const add = database.prepare("INSERT INTO notes (ticket, since, text) VALUES (?, ?, ?)");
			for (const { ticket, since, text } of notes) add.run(ticket, since, text);
			database.exec("COMMIT");
		},
		notes(): Note[] {
			return database.prepare("SELECT * FROM notes ORDER BY rowid").all().map((row) => ({ ...row }) as Note);
		},

		close() {
			database.close();
		},
	};
}

const dollars = (cost: number) => `$${cost.toFixed(4)}`;

function describeRun(run: Run) {
	const lines = [
		`#${run.ticket} ${run.step}, try ${run.try}, started ${run.starts}x: ${run.outcome ?? (run.ended ? "gone" : "not ended")}`,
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
