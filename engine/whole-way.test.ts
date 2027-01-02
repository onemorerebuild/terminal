// The real engine with its real flow, steps and git, in a home folder of its own. Only GitHub, `pi` and `systemd` are played.
import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { takeTurn } from "../.pi/extensions/tickets/chain-in-test.ts";
import { project } from "../.pi/extensions/tickets/github.ts";
import { gitHub, TICKET } from "./github-in-test.ts";
import { openMemory } from "./memory.ts";
import type { Act } from "./pi-in-test.ts";
import { statusText } from "./status.ts";
import { stopUnits } from "./systemd-in-test.ts";

const SOURCE = path.resolve(import.meta.dirname, "..");
/** A ticket that is this long at one step waits for something that does not come. */
const SECONDS_FOR_A_STEP = 30;

const bash = (command: string): Act => ({ tool: "bash", input: { command } });
const end = (outcome: string, text: string): Act => ({ tool: "step_done", input: { outcome, text } });
const commit = (line: string) => bash(`echo '${line}' >> cursor && git add cursor && git commit -q -m 'Ticket ${TICKET.number}: ${line}'`);

/** What the agent does in each try. An act costs 0.5. */
const PLAYS: Record<string, Act[]> = {
	"build-1": [bash('until [ -e "$HOME/go" ]; do sleep 0.05; done'), commit("it blinks"), end("built", "It blinks.")],
	"review-1": [bash("grep -qx 'it blinks' cursor"), end("high", "It never stops.")],
	"build-2": [commit("it stops"), end("built", "It stops.")],
	"review-2": [end("good", "Look at the cursor.")],
};

/** Notes each start of an agent, and plays its try. */
const PLAYED_PI = `#!/bin/sh
try=$(basename "$ENGINE_RUN")
echo "$try" >> "$HOME/agents"
PLAY=$(cat "$HOME/$try.json") exec node ${JSON.stringify(path.join(import.meta.dirname, "pi-in-test.ts"))} "$@"
`;
const played = (file: string, program = "") => `#!/bin/sh\nexec node ${JSON.stringify(path.join(import.meta.dirname, file))} ${program} "$@"\n`;

function setUp(context: TestContext) {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "whole-way-"));
	const [repo, bin, log] = ["repo", "bin", "engine.log"].map((name) => path.join(home, name));
	const engineFolder = path.join(home, ".worktrees/terminal-engine");
	const env = { HOME: home, PATH: `${bin}:${process.env.PATH}` };
	const run = (program: string, ...args: string[]) => execFileSync(program, args, { cwd: fs.existsSync(repo) ? repo : home, env, encoding: "utf8" }).trim();

	fs.mkdirSync(bin);
	const programs = { pi: PLAYED_PI, gh: played("github-in-test.ts"), "systemd-run": played("systemd-in-test.ts", "systemd-run"), systemctl: played("systemd-in-test.ts", "systemctl") };
	for (const [name, text] of Object.entries(programs)) fs.writeFileSync(path.join(bin, name), text, { mode: 0o755 });
	for (const [name, acts] of Object.entries(PLAYS)) fs.writeFileSync(path.join(home, `${name}.json`), JSON.stringify(acts));

	const key = path.join(home, "key");
	run("ssh-keygen", "-q", "-t", "ed25519", "-N", "", "-f", key);
	fs.writeFileSync(`${key}.signers`, `${project.email} ${fs.readFileSync(`${key}.pub`, "utf8")}`);
	for (const [name, value] of [["user.name", project.agent], ["user.email", project.email], ["user.signingkey", key], ["commit.gpgsign", "true"], ["gpg.format", "ssh"], ["gpg.ssh.allowedSignersFile", `${key}.signers`]])
		run("git", "config", "--global", name, value);

	run("git", "init", "-q", "--bare", "-b", "main", "origin");
	run("git", "init", "-q", "-b", "main", "repo");
	run("git", "remote", "add", "origin", path.join(home, "origin"));
	for (const part of ["engine", ".pi", ".gitignore"]) fs.cpSync(path.join(SOURCE, part), path.join(repo, part), { recursive: true });
	const flowFile = path.join(repo, "engine/flow.yaml");
	const flow = fs.readFileSync(flowFile, "utf8");
	// Only the time between two looks is not the real one: that is a minute.
	const quickFlow = flow.replace(/^look_every_seconds: .*$/m, "look_every_seconds: 0.5");
	assert.notEqual(quickFlow, flow);
	fs.writeFileSync(flowFile, quickFlow);
	run("git", "add", ".");
	run("git", "commit", "-q", "-m", "start");
	run("git", "push", "-q", "origin", "main");

	const github = gitHub(home);
	const memory = openMemory(path.join(engineFolder, "memory.db"));
	let engine: ChildProcess | undefined;
	const startEngine = () => {
		const output = fs.openSync(log, "a");
		engine = spawn("node", ["engine/main.ts", "engine/flow.yaml"], { cwd: repo, env, stdio: ["ignore", output, output] });
		fs.closeSync(output);
	};
	const killEngine = async () => {
		if (!engine || engine.exitCode !== null || engine.signalCode !== null) return;
		const gone = once(engine, "exit");
		engine.kill("SIGKILL");
		await gone;
	};
	context.after(async () => {
		await killEngine();
		stopUnits(home);
		memory.close();
		fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
	});

	const stepNow = () => {
		const [ticket] = memory.tickets();
		return ticket ? `${ticket.step}, try ${ticket.try}` : "the start";
	};
	const until = async (what: string, holds: () => boolean) => {
		let [step, since] = [stepNow(), Date.now()];
		while (!holds()) {
			if (stepNow() !== step) [step, since] = [stepNow(), Date.now()];
			const stoodStill = Date.now() - since >= SECONDS_FOR_A_STEP * 1000;
			assert.ok(!stoodStill, `It stands still at ${step}, and waits until ${what}.\n${statusText(memory)}\n${fs.readFileSync(log, "utf8")}`);
			await pause(50);
		}
	};
	/** A try of `ci` starts again at each look, the others stay as they are. */
	const remembered = () => memory.runs().filter(({ step }) => step !== "ci");
	const killAndStartAgain = async () => {
		const before = remembered();
		await killEngine();
		const looks = github.looks();
		startEngine();
		// One can still be of the killed engine, and a look is over when the next one starts.
		await until("the new engine looked", () => github.looks() >= looks + 3);
		assert.deepEqual(remembered(), before, "the new engine does not know what the killed one started");
	};
	return {
		github, memory, startEngine, killAndStartAgain, until,
		git: (...args: string[]) => run("git", ...args),
		letBuilderWork: () => fs.writeFileSync(path.join(home, "go"), ""),
		agents: () => (fs.existsSync(path.join(home, "agents")) ? fs.readFileSync(path.join(home, "agents"), "utf8").trim().split("\n") : []),
		worktrees: () => fs.readdirSync(path.join(engineFolder, "trees")),
		sessionOf: (attempt: string) => fs.readFileSync(path.join(engineFolder, "runs", String(TICKET.number), attempt, "session.jsonl"), "utf8"),
	};
}

test("a ticket goes from the column to main once, with a review that sends it back and an engine that is killed twice", async (context) => {
	await takeTurn();
	const { github, memory, startEngine, killAndStartAgain, until, git, letBuilderWork, agents, worktrees, sessionOf } = setUp(context);

	startEngine();
	await until("the builder works", () => agents().length > 0);
	await killAndStartAgain();
	letBuilderWork();

	await until("it waits for CI", () => memory.runs().some(({ step, outcome }) => step === "ci" && outcome === "wait"));
	await killAndStartAgain();
	github.letCiPass();

	await until("the user is told to merge", () => github.comments().some(({ body }) => body.includes("you can merge it")));
	github.merge();
	await until("it is done", () => memory.tickets()[0].state === "done");

	assert.deepEqual(agents(), ["build-1", "review-1", "build-2", "review-2"]);
	assert.match(sessionOf("build-2"), /It never stops\./);
	assert.deepEqual(
		memory.runs().map(({ step, try: attempt, outcome, cost }) => [step, attempt, outcome, cost]),
		[
			["prepare", 1, "ready", null],
			["build", 1, "built", 1.5],
			["check", 1, "right", null],
			["review", 1, "high", 1],
			["build", 2, "built", 1],
			["check", 2, "right", null],
			["review", 2, "good", 0.5],
			["ci", 1, "green", null],
			["pull-request", 1, "merged", null],
		],
	);
	assert.deepEqual(github.requests().map(({ title, body }) => [title, body]), [["Ticket 7: The cursor blinks", "Look at the cursor.\n\nCloses #7"]]);
	assert.equal(github.comments().length, 2, "that it waits for CI, and that it can be merged");
	assert.deepEqual(github.git("log", "--topo-order", "--format=%s", "main").split("\n"), ["Merge the pull request", "Ticket 7: it stops", "Ticket 7: it blinks", "start"]);
	assert.equal(github.git("show", "main:cursor"), "it blinks\nit stops");
	assert.deepEqual(worktrees(), []);
	for (const branches of [git("branch", "--format=%(refname:short)"), github.git("branch", "--format=%(refname:short)")]) assert.equal(branches, "main");
});
