import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as wait } from "node:timers/promises";
import { command } from "../.pi/extensions/tickets/github.ts";
import { EXAMPLE_JOB, type Job, jobFile, type Result, resultFile } from "./agreement.ts";
import type { Act } from "./pi-in-test.ts";

const bash = (command: string): Act => ({ tool: "bash", input: { command } });
const end = (outcome: string, text = "It works."): Act => ({ tool: "step_done", input: { outcome, text } });
const commit = (file: string, lines: string) => bash(`printf '${lines}' >> ${file} && git add ${file} && git commit -q -m 'Ticket 302: ${file}'`);
const reviewer = { outcomes: ["good", "high"], agent: { ...EXAMPLE_JOB.agent!, profile: "reviewer" } };

/** A worktree with one commit, and a `pi` that is played. */
async function setUp(context: TestContext) {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "engine-"));
	context.after(() => fs.rmSync(folder, { recursive: true }));
	const [tree, bin] = ["tree", "bin"].map((name) => path.join(folder, name));
	for (const made of [tree, bin]) fs.mkdirSync(made);
	fs.writeFileSync(path.join(bin, "pi"), `#!/bin/sh\nexec node ${JSON.stringify(path.join(import.meta.dirname, "pi-in-test.ts"))} "$@"\n`, { mode: 0o755 });
	const git = (...args: string[]) => command("git", args, tree);
	await git("init", "-q", "-b", EXAMPLE_JOB.branch);
	for (const [name, value] of [["user.name", "Test"], ["user.email", "test@example.com"], ["commit.gpgsign", "false"]]) await git("config", name, value);
	fs.writeFileSync(path.join(tree, ".gitignore"), "/TICKET.md\n");
	await git("add", ".gitignore");
	await git("commit", "-q", "-m", "start");
	await git("update-ref", "refs/remotes/origin/main", "HEAD");

	const newRun = (name: string, job: Partial<Job> = {}) => {
		const run = path.join(folder, name);
		fs.mkdirSync(run);
		const agent = { ...EXAMPLE_JOB.agent!, ...job.agent, session: path.join(run, "session.jsonl") };
		fs.writeFileSync(jobFile(run), JSON.stringify({ ...EXAMPLE_JOB, worktree: tree, ...job, agent }));
		return run;
	};
	const start = (run: string, acts: Act[]) => {
		const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, PLAY: JSON.stringify(acts) };
		return spawn("node", [path.join(import.meta.dirname, "agent.ts"), run], { env, detached: true, stdio: "ignore" });
	};
	/** Gives the result, or nothing when there is none. */
	const play = async (run: string, ...acts: Act[]): Promise<Result | undefined> => {
		const [code] = await once(start(run, acts), "exit");
		const isThere = fs.existsSync(resultFile(run));
		assert.equal(code === 0, isThere);
		return isThere ? JSON.parse(fs.readFileSync(resultFile(run), "utf8")) : undefined;
	};
	return { tree, git, newRun, start, play };
}

const messages = (run: string) => {
	const file = path.join(run, "session.jsonl");
	return fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter((line) => line.endsWith("}")).flatMap((line) => JSON.parse(line).message ?? []) : [];
};
const prompts = (run: string): string[] => messages(run).flatMap(({ role, content }) => (role === "user" ? content : []));
const refusals = (run: string): string[] => messages(run).flatMap(({ isError, content }) => (isError ? content[0].text : []));

test("the outcome, the text and the costs are in the result, without what a merge brought in", async (context) => {
	const { tree, git, newRun, play } = await setUp(context);
	await git("checkout", "-q", "-b", "main");
	fs.writeFileSync(path.join(tree, "of-main"), "1\n2\n3\n");
	await git("add", "of-main");
	await git("commit", "-q", "-m", "newer");
	await git("update-ref", "refs/remotes/origin/main", "HEAD");
	await git("checkout", "-q", EXAMPLE_JOB.branch);

	const result = await play(newRun("run"), commit("one", "1\\n2\\n"), bash("git merge -q --no-edit origin/main"), commit("one", "3\\n"), commit("two", "1\\n"), end("built", "It blinks."));
	assert.ok(fs.existsSync(path.join(tree, "of-main")));
	assert.deepEqual(result, {
		outcome: "built",
		text: "It blinks.",
		usage: { model: EXAMPLE_JOB.agent!.model, tokens: { input: 5, output: 10, cache_read: 15, cache_write: 20 }, cost: 2.5, seconds: 10, files_changed: 2, lines_changed: 4 },
	});
});

test("the agent gets the ticket, which step sent it here, and the answer with its question", async (context) => {
	const { tree, newRun, play } = await setUp(context);
	const question = { step: "build", try: 1, agent: "builder", outcome: "question", text: "Fast or slow?" };
	const answered = newRun("answered", { answer: "Slow.", runs: [question] });
	await play(answered, end("built"));
	assert.equal(fs.readFileSync(path.join(tree, "TICKET.md"), "utf8"), "# Ticket 302: The cursor blinks\n\n## Do\n\nThe cursor blinks.\n");
	const [prompt] = prompts(answered);
	for (const part of ["/skill:unit-tests /skill:writing-rust ", "`check`", "`wrong`", "There are changes without a commit.", "Fast or slow?", "Slow."]) assert.ok(prompt.includes(part), part);

	const notAnswered = newRun("not-answered", { answer: "", from: undefined, runs: [question] });
	await play(notAnswered, end("built"));
	assert.deepEqual(prompts(notAnswered), ["/skill:unit-tests /skill:writing-rust Do the step `build` for the ticket in TICKET.md."]);
});

test("an outcome that the flow does not have, a path of a home folder, gh and git push are refused, and the agent goes on", async (context) => {
	const { newRun, play } = await setUp(context);
	const run = newRun("run");
	const homePath = ["", "home", "someone"].join("/");
	const result = await play(run, bash("gh issue list"), bash("git push"), end("good"), end("built", `See ${homePath}`), end("question", "Which one?"));
	assert.deepEqual([result?.outcome, result?.text], ["question", "Which one?"]);
	const told = [/ticket tools/, /a script pushes it/, /no outcome "good".*`built`, `question`/, /home folder/];
	const refused = refusals(run);
	assert.equal(refused.length, told.length);
	for (const [at, reason] of told.entries()) assert.match(refused[at], reason);
});

test("without step_done, or when the model fails, there is no result", async (context) => {
	const { newRun, play } = await setUp(context);
	assert.equal(await play(newRun("stops"), bash("true"), "stops"), undefined);
	assert.equal(await play(newRun("fails"), "fails"), undefined);
	assert.equal(await play(newRun("fails-after"), end("built"), "fails"), undefined);
});

test("a try that was cut off goes on in its own session and counts both parts once, a new try is fresh", async (context) => {
	const { tree, newRun, start, play } = await setUp(context);
	const run = newRun("build-1");
	const cutOff = start(run, [commit("one", "1\\n"), end("built", "Too early."), "hangs"]);
	while (messages(run).length < 5) await wait(20);
	process.kill(-cutOff.pid!, "SIGKILL");
	await once(cutOff, "exit");
	assert.equal(fs.existsSync(resultFile(run)), false);
	// What a kill can leave of the line that was being written.
	fs.appendFileSync(path.join(run, "session.jsonl"), '{"type":"mess\n');

	assert.equal(await play(run, "stops"), undefined, "what it said before the cut does not count");
	const result = await play(run, commit("two", "1\\n2\\n"), end("built", "Both."));
	assert.equal(prompts(run).length, 3);
	assert.match(prompts(run)[2], /^You were stopped/);
	assert.equal(result?.text, "Both.");
	assert.deepEqual([result?.usage?.cost, result?.usage?.files_changed, result?.usage?.lines_changed], [2.5, 2, 3]);

	const next = newRun("build-2");
	const fresh = await play(next, end("built"));
	assert.match(prompts(next)[0], /^\/skill:/);
	assert.deepEqual([fresh?.usage?.cost, fresh?.usage?.files_changed], [0.5, 0]);
	assert.ok(fs.existsSync(path.join(tree, "two")));
});

test("a reviewer that changed something gives no result, and its changes are gone", async (context) => {
	const { tree, git, newRun, start, play } = await setUp(context);
	const head = await git("rev-parse", "HEAD");
	assert.equal((await play(newRun("good", reviewer), bash("echo 1 > tried && rm tried"), end("good")))?.outcome, "good");

	const isPutBack = async (why: string) => {
		assert.deepEqual([await git("rev-parse", "HEAD"), await git("branch", "--show-current"), await git("status", "--porcelain")], [head, EXAMPLE_JOB.branch, ""], why);
	};
	const changes = { file: bash("echo more >> .gitignore; echo 1 > new"), commit: commit("new", "1\\n"), branch: bash("git checkout -q -b other") };
	for (const [name, change] of Object.entries(changes)) {
		assert.equal(await play(newRun(name, reviewer), change, end("good")), undefined, name);
		await isPutBack(name);
	}
	assert.equal(await play(newRun("model-fails", reviewer), changes.commit, "fails"), undefined);
	await isPutBack("model fails");

	const run = newRun("cut-off", reviewer);
	const cutOff = start(run, [changes.file, "hangs"]);
	while (messages(run).length < 3) await wait(20);
	process.kill(-cutOff.pid!, "SIGKILL");
	await once(cutOff, "exit");
	assert.ok(fs.existsSync(path.join(tree, "new")));
	assert.equal(await play(run, end("good")), undefined, "changed before the cut");
	await isPutBack("cut off");
});
