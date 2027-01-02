// Real units of `systemd`, with small programs.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test, type TestContext } from "node:test";
import { look, prepare as prepareFolder, type Run, start, stop } from "./units.ts";

const units = path.join(import.meta.dirname, "units.ts");

// What every program of these tests can use. Its run folder is `folder`.
const PRELUDE = `
import * as fs from "node:fs";
import { execFileSync, spawn } from "node:child_process";
const folder = process.argv[2];
const result = (outcome) => fs.writeFileSync(folder + "/result.json", JSON.stringify({ outcome, text: "" }));
const go = async () => { while (!fs.existsSync(folder + "/go")) await new Promise((done) => setTimeout(done, 20)); };
`;

let made = 0;

/** A run with its own folder and name, and the program that it will run. */
function prepare(context: TestContext, code: string): Run & { program: string } {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "units "));
	const run = { unit: `terminal-engine-test-${process.pid}-${++made}`, folder, start: 1, program: path.join(folder, "program.mjs") };
	prepareFolder(folder);
	fs.writeFileSync(run.program, PRELUDE + code);
	context.after(async () => {
		await stop(run);
		fs.rmSync(folder, { recursive: true, force: true });
	});
	return run;
}

async function until(holds: () => boolean | Promise<boolean>): Promise<void> {
	const end = Date.now() + 10_000;
	while (!(await holds())) {
		assert.ok(Date.now() < end, "It did not happen in 10 seconds.");
		await new Promise((done) => setTimeout(done, 20));
	}
}

const ended = async (run: Run) => {
	await until(async () => (await look(run)).state !== "runs");
	return look(run);
};

const log = (run: Run) => fs.readFileSync(path.join(run.folder, "log"), "utf8");
const letGo = (run: Run) => fs.writeFileSync(path.join(run.folder, "go"), "");
const done = (outcome: string) => ({ state: "ended", result: { outcome, text: "" } });

test("a run goes on and gives its result when the program that started it is killed", async (context) => {
	const run = prepare(context, `await go(); result("built");`);
	const starter = spawn(process.execPath, [
		"--input-type=module",
		"--eval",
		`import { start } from ${JSON.stringify(units)};
		await start(${JSON.stringify(run)}, ${JSON.stringify(run.program)});
		console.log("started");
		setInterval(() => {}, 1000);`,
	]);
	context.after(() => starter.kill("SIGKILL"));
	let said = "";
	starter.stdout.on("data", (data) => (said += data));
	await until(() => said.includes("started"));
	starter.kill("SIGKILL");
	await new Promise((gone) => starter.once("exit", gone));

	assert.deepEqual(await look(run), { state: "runs" });
	letGo(run);
	assert.deepEqual(await ended(run), done("built"));
});

test("starting a run twice gives one process, and what it prints is in its log", async (context) => {
	const run = prepare(context, `console.log("out"); console.error("err"); await go(); result("built");`);
	await Promise.all([start(run, run.program), start(run, run.program)]);
	await start(run, run.program);
	letGo(run);

	assert.deepEqual(await ended(run), done("built"));
	// Also when it is asked again after the end, as by an engine that was killed.
	await start(run, run.program);
	assert.deepEqual(await ended(run), done("built"));
	assert.equal(log(run), "out\nerr\n");
});

test("a program that crashes or writes half a result is gone", async (context) => {
	const programs = [
		`process.exit(1);`,
		`fs.writeFileSync(folder + "/result.json", '{"outcome":"bui');`,
		`fs.writeFileSync(folder + "/result.json", '{"outcome":"built"}');`,
	];
	for (const code of programs) {
		const run = prepare(context, `console.log("ran"); ${code}`);
		await start(run, run.program);

		assert.deepEqual(await ended(run), { state: "gone" }, code);
		assert.equal(log(run), "ran\n", code);
		// Its name is free again.
		const again = { ...run, start: 2 };
		await start(again, run.program);
		assert.deepEqual(await ended(again), { state: "gone" }, code);
		assert.equal(log(run), "ran\nran\n", code);
	}
});

test("a run that gave wait runs again under the same name, without its old result", async (context) => {
	const run = prepare(context, `result("wait");`);
	await start(run, run.program);
	assert.deepEqual(await ended(run), done("wait"));

	fs.writeFileSync(run.program, `${PRELUDE} console.log("again"); process.exit(1);`);
	const again = { ...run, start: 2 };
	assert.deepEqual(await look(again), { state: "not started" });
	await start(again, run.program);

	assert.deepEqual(await ended(again), { state: "gone" });
	assert.equal(log(run), "again\n");
});

test("after a stop nothing of the run is left, also not in the background", async (context) => {
	const run = prepare(
		context,
		`const child = spawn("sleep", ["60"], { detached: true, stdio: "ignore" });
		console.log(process.pid, child.pid);
		await go();`,
	);
	await start(run, run.program);
	await until(() => fs.existsSync(path.join(run.folder, "log")) && log(run).endsWith("\n"));
	const processes = log(run).trim().split(" ").map(Number);
	const alive = (pid: number) => fs.existsSync(`/proc/${pid}`);
	assert.deepEqual(processes.map(alive), [true, true]);

	await stop(run);

	await until(() => !processes.some(alive));
	assert.deepEqual(await look(run), { state: "gone" });
});

test("a commit made by a run in a worktree has the name and signature of the home folder", async (context) => {
	// A home folder of its own, so that only the `HOME` that the run gets can sign.
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "home-"));
	const before = process.env.HOME;
	process.env.HOME = home;
	context.after(() => {
		process.env.HOME = before;
		fs.rmSync(home, { recursive: true, force: true });
	});
	const key = path.join(home, "key");
	execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key]);
	fs.writeFileSync(path.join(home, "signers"), `we@example.org ${fs.readFileSync(`${key}.pub`, "utf8")}`);
	fs.writeFileSync(
		path.join(home, ".gitconfig"),
		`[user]\nname = We\nemail = we@example.org\nsigningkey = ${key}\n[commit]\ngpgsign = true\n[gpg]\nformat = ssh\n[gpg "ssh"]\nallowedSignersFile = ${home}/signers\n`,
	);
	const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
	const repository = path.join(home, "repository");
	const tree = path.join(home, "tree");
	git("init", "--quiet", repository);
	git("-C", repository, "commit", "--quiet", "--allow-empty", "-m", "first");
	git("-C", repository, "worktree", "add", "--quiet", tree);

	const run = prepare(context, `execFileSync("git", ["-C", ${JSON.stringify(tree)}, "commit", "--allow-empty", "-m", "of the run"]); result("built");`);
	await start(run, run.program);

	assert.deepEqual(await ended(run), done("built"), fs.readFileSync(path.join(run.folder, "log"), "utf8"));
	assert.equal(git("-C", tree, "log", "-1", "--format=%s|%an|%G? %GS"), "of the run|We|G we@example.org");
});
