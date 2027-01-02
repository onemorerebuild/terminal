import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test, type TestContext } from "node:test";
import { command, project } from "../.pi/extensions/tickets/github.ts";
import { EXAMPLE_JOB, jobFile, resultFile, type Result } from "./agreement.ts";

const NUMBER = "Ticket 302: ";

/** A main folder with the scripts in it, its GitHub, and a home folder of its own. */
async function setUp(context: TestContext) {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "engine-"));
	context.after(() => fs.rmSync(folder, { recursive: true }));
	const [github, main, home, run, key] = ["github", "main", "home", "run", "key"].map((name) => path.join(folder, name));
	const env = { ...process.env, HOME: home, GIT_CONFIG_GLOBAL: path.join(folder, "gitconfig"), GIT_CONFIG_SYSTEM: "/dev/null" };
	await command("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key], folder);
	fs.writeFileSync(`${key}.signers`, `${project.email} ${fs.readFileSync(`${key}.pub`, "utf8")}`);
	fs.writeFileSync(env.GIT_CONFIG_GLOBAL, `[user]\nname = Test\nemail = ${project.email}\nsigningkey = ${key}\n[gpg]\nformat = ssh\n[gpg "ssh"]\nallowedSignersFile = ${key}.signers\n`);
	fs.mkdirSync(run);

	// What git says about the account and the signature has to be that of the test, also in `command`.
	const before = { ...process.env };
	Object.assign(process.env, env);
	context.after(() => void (process.env = before));

	const git = (tree: string, ...args: string[]) => command("git", args, tree);
	const commit = async (tree: string, file: string, message: string, ...options: string[]) => {
		fs.writeFileSync(path.join(tree, file), `${message}\n`);
		await git(tree, "add", file);
		await git(tree, "commit", "-q", "-S", "-m", message, ...options);
	};
	await git(folder, "init", "-q", "-b", "main", github);
	for (const part of ["engine", ".pi/extensions/tickets"]) fs.cpSync(path.resolve(import.meta.dirname, "..", part), path.join(github, part), { recursive: true });
	await git(github, "add", ".");
	await commit(github, "shared", `${NUMBER}start`);
	await git(folder, "clone", "-q", github, main);

	const job = { ...EXAMPLE_JOB, worktree: path.join(home, "trees", "302"), branch: "ticket/302-the-cursor-blinks" };
	fs.writeFileSync(jobFile(run), JSON.stringify(job));
	const step = async (script: string): Promise<Result> => {
		fs.rmSync(resultFile(run), { force: true });
		await command("node", [path.join(main, "engine/steps", `${script}.ts`), run], folder);
		return JSON.parse(fs.readFileSync(resultFile(run), "utf8"));
	};
	return { github, main, job, tree: job.worktree, git, commit, step };
}

test("prepare starts from the newest main, and a second run keeps what is in the worktree", async (context) => {
	const { github, job, tree, git, commit, step } = await setUp(context);
	await commit(github, "newer", `${NUMBER}newer`);

	assert.equal((await step("prepare")).outcome, "ready");
	assert.equal(await git(tree, "branch", "--show-current"), job.branch);
	assert.equal(await git(tree, "rev-parse", "HEAD"), await git(github, "rev-parse", "main"));

	await commit(tree, "own", `${NUMBER}own`);
	fs.writeFileSync(path.join(tree, "loose"), "not committed\n");
	const head = await git(tree, "rev-parse", "HEAD");
	await commit(github, "later", `${NUMBER}later`);

	assert.equal((await step("prepare")).outcome, "ready");
	assert.equal(await git(tree, "rev-parse", "HEAD"), head);
	assert.equal(fs.readFileSync(path.join(tree, "loose"), "utf8"), "not committed\n");
});

test("check gives every reason, and changes nothing in the worktree", async (context) => {
	const { tree, git, commit, step } = await setUp(context);
	await step("prepare");
	const empty = await step("check");
	assert.equal(empty.outcome, "wrong");
	assert.match(empty.text, /^There is no commit\. Commit/);

	await commit(tree, "own", "It blinks");
	fs.writeFileSync(path.join(tree, "loose"), "not committed\n");
	const state = async () => [await git(tree, "rev-parse", "HEAD"), await git(tree, "status", "--porcelain")];
	const before = await state();
	const { outcome, text } = await step("check");

	assert.equal(outcome, "wrong");
	assert.match(text, /changes without a commit\. Commit/);
	assert.match(text, /wrong name\. Call it/);
	assert.deepEqual(await state(), before);
});

test("check finds a branch right that took in main", async (context) => {
	const { github, tree, git, commit, step } = await setUp(context);
	await step("prepare");
	await commit(tree, "own", `${NUMBER}own`);
	await commit(github, "newer", `${NUMBER}newer`);
	await git(tree, "fetch", "-q", "origin");
	await git(tree, "merge", "-q", "--no-ff", "-S", "-m", "Merge main", "origin/main");

	assert.equal((await step("check")).outcome, "right");
});
