import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { type TestContext, test } from "node:test";
import { EXAMPLE_RESULT } from "./agreement.ts";
import { openMemory } from "./memory.ts";

const MEMORY = path.join(import.meta.dirname, "memory.ts");
const BUILD = { ticket: 302, step: "build", try: 1, main_commit: "abc123", difficulty: "Light" };

function temporaryHome(t: TestContext) {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "memory-"));
	t.after(() => fs.rmSync(home, { recursive: true }));
	return home;
}

function temporaryMemory(t: TestContext) {
	const memory = openMemory(path.join(temporaryHome(t), "memory.db"));
	t.after(() => memory.close());
	return memory;
}

/** Runs the command as the user does, with `home` as home folder. */
const command = (home: string, ...args: string[]) =>
	execFileSync(process.execPath, [MEMORY, ...args], { env: { ...process.env, HOME: home }, encoding: "utf8" });

const memoryIn = (home: string) => openMemory(path.join(home, ".worktrees/terminal-engine/memory.db"));

test("what was written is there after the program is killed", (t) => {
	const file = path.join(temporaryHome(t), "memory.db");
	const program = `
		import { openMemory } from ${JSON.stringify(MEMORY)};
		const memory = openMemory(${JSON.stringify(file)});
		memory.addTicket(302, "The cursor blinks", "name: ticket", "prepare");
		memory.startRun(${JSON.stringify(BUILD)});
		process.kill(process.pid, "SIGKILL");
	`;
	const killed = spawnSync(process.execPath, ["--input-type=module", "-e", program]);
	assert.equal(killed.signal, "SIGKILL", String(killed.stderr));

	const memory = openMemory(file);
	t.after(() => memory.close());
	assert.equal(memory.tickets()[0]?.flow, "name: ticket");
	assert.equal(memory.runs()[0]?.step, "build");
});

test("a ticket goes on, to the user and to done, and keeps its title and flow", (t) => {
	const memory = temporaryMemory(t);
	const [title, flow] = ["The cursor blinks", "name: ticket"];
	memory.addTicket(302, title, flow, "prepare");

	memory.moveTicket(302, "build", 2);
	memory.giveToUser(302, "a question", "2027-01-02T10:00:00Z");
	const ticket = () => ({ ...memory.tickets()[0], since: "" });
	assert.deepEqual(ticket(), { number: 302, title, flow, step: "build", try: 2, state: "user", why: "a question", placed: "2027-01-02T10:00:00Z", since: "", answer: null });

	assert.equal(memory.letGoOn(302, 3, "Slow."), true);
	assert.equal(memory.letGoOn(302, 4, ""), false);
	assert.deepEqual(ticket(), { number: 302, title, flow, step: "build", try: 3, state: "runs", why: null, placed: null, since: "", answer: "Slow." });

	memory.moveTicket(302, "check", 1);
	assert.deepEqual(ticket(), { number: 302, title, flow, step: "check", try: 1, state: "runs", why: null, placed: null, since: "", answer: null });

	memory.finishTicket(302);
	assert.equal(memory.tickets()[0]?.state, "done");
});

test("the same ticket, step and try is one run", (t) => {
	const memory = temporaryMemory(t);
	memory.startRun(BUILD);
	assert.throws(() => memory.startRun(BUILD), /UNIQUE/);

	memory.endRun(BUILD, { outcome: "wait", text: "CI runs" });
	memory.startAgain({ ...BUILD, main_commit: "def456" });

	const [run, second] = memory.runs();
	assert.equal(second, undefined);
	assert.deepEqual([run?.starts, run?.main_commit, run?.ended, run?.outcome], [2, "def456", null, null]);
});

test("how often a run was gone is counted until it has a result", (t) => {
	const memory = temporaryMemory(t);
	memory.startRun(BUILD);
	memory.loseRun(BUILD);
	memory.startAgain(BUILD);
	memory.loseRun(BUILD);
	assert.equal(memory.runs()[0]?.gone, 2);
	memory.startAgain(BUILD);
	memory.undoStart(BUILD);
	assert.deepEqual([memory.runs()[0]?.starts, memory.runs()[0]?.gone], [2, 2]);
	memory.startAgain(BUILD);
	memory.endRun(BUILD, { outcome: "wait", text: "" });
	assert.equal(memory.runs()[0]?.gone, 0);
});

test("a run keeps what the agent used", (t) => {
	const memory = temporaryMemory(t);
	memory.startRun(BUILD);
	memory.endRun(BUILD, EXAMPLE_RESULT);

	const [run] = memory.runs(302);
	assert.deepEqual(
		{ ...run, started: "", ended: "" },
		{
			...BUILD,
			starts: 1,
			gone: 0,
			started: "",
			ended: "",
			outcome: "built",
			text: "The change has its commit.",
			model: "anthropic/claude-sonnet-5-6:low",
			input: 1200,
			output: 800,
			cache_read: 30000,
			cache_write: 4000,
			cost: 0.05,
			files_changed: 2,
			lines_changed: 14,
		},
	);
});

test("a ticket or run that is not there is told", (t) => {
	const memory = temporaryMemory(t);
	assert.throws(() => memory.finishTicket(7), /no ticket 7/);
	assert.throws(() => memory.endRun(BUILD, EXAMPLE_RESULT), /no run of ticket 302, step build, try 1/);
});

test("the command shows the runs of all tickets or one, with their total cost", (t) => {
	const home = temporaryHome(t);
	const memory = memoryIn(home);
	for (const run of [BUILD, { ...BUILD, try: 2 }, { ...BUILD, ticket: 303 }]) {
		memory.startRun(run);
		memory.endRun(run, EXAMPLE_RESULT);
	}
	memory.close();

	const all = command(home);
	assert.match(all, /#303 build, try 1/);
	assert.match(all, /Total cost: \$0\.1500/);
	const one = command(home, "302");
	assert.doesNotMatch(one, /#303/);
	assert.match(one, /Total cost: \$0\.1000/);
});

test("the command works while another process writes", (t) => {
	const home = temporaryHome(t);
	const memory = memoryIn(home);
	memory.startRun(BUILD);
	memory.close();
	const writer = new DatabaseSync(path.join(home, ".worktrees/terminal-engine/memory.db"));
	t.after(() => writer.close());
	writer.exec("BEGIN EXCLUSIVE; UPDATE runs SET starts = 9");

	assert.match(command(home), /#302 build, try 1, started 1x: not ended/);
});
