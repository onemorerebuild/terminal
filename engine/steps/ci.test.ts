import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { type TestContext, test } from "node:test";
import { EXAMPLE_JOB, jobFile, type Result, resultFile, scriptFile } from "../agreement.ts";

/** Stands in for `gh`: CI has one run for each commit that the test gave one. */
const GH = `#!${process.execPath}
const fs = require("node:fs");
const file = process.env.CI_FILE;
const ci = JSON.parse(fs.readFileSync(file, "utf8"));
const args = process.argv.slice(2);
if (args[1] === "list") {
	const run = ci.runs[args[args.indexOf("--commit") + 1]];
	console.log(JSON.stringify(run ? [run] : []));
} else if (args[1] === "view") console.log(ci.log);
else if (args[1] === "rerun") {
	const run = Object.values(ci.runs).find((run) => String(run.databaseId) === args[2]);
	Object.assign(run, { status: "queued", conclusion: "", attempt: run.attempt + 1 });
	ci.reruns++;
	fs.writeFileSync(file, JSON.stringify(ci));
}
`;

const NETWORK_GONE = "test\tTest\t2027-01-01T00:00:00Z error: unable to download 'https://cache.example'";

function world(context: TestContext) {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "ci-step-"));
	context.after(() => fs.rmSync(folder, { recursive: true }));
	const [origin, worktree, bin] = ["origin", "tree", "bin"].map((name) => path.join(folder, name));
	const env = { ...process.env, HOME: folder, PATH: `${bin}:${process.env.PATH}`, CI_FILE: path.join(folder, "ci.json") };
	const git = (tree: string, ...args: string[]) => execFileSync("git", args, { cwd: tree, env, encoding: "utf8", stdio: "pipe" }).trim();

	fs.mkdirSync(bin);
	fs.writeFileSync(path.join(bin, "gh"), GH, { mode: 0o755 });
	git(folder, "init", "-q", "--bare", origin);
	const pushes = path.join(folder, "pushes");
	const hook = path.join(origin, "hooks/post-receive");
	fs.writeFileSync(hook, `#!/bin/sh\necho push >> '${pushes}'\n`, { mode: 0o755 });

	const clone = (tree: string) => {
		git(folder, "clone", "-q", origin, tree);
		for (const [name, value] of [["user.name", "Test"], ["user.email", "test@example.com"], ["commit.gpgsign", "false"]]) git(tree, "config", name, value);
		git(tree, "checkout", "-q", "-B", EXAMPLE_JOB.branch);
	};
	const commit = (tree: string, text: string) => {
		fs.writeFileSync(path.join(tree, "work"), text);
		git(tree, "add", "work");
		git(tree, "commit", "-q", "-m", text);
		return git(tree, "rev-parse", "HEAD");
	};
	clone(worktree);

	const ci = { runs: {} as Record<string, object>, log: "", reruns: 0 };
	const read = (): typeof ci => JSON.parse(fs.readFileSync(env.CI_FILE, "utf8"));
	const write = (news: Partial<typeof ci>) => fs.writeFileSync(env.CI_FILE, JSON.stringify({ ...read(), ...news }));
	fs.writeFileSync(env.CI_FILE, JSON.stringify(ci));
	/** What GitHub says from now on about the run of this commit. */
	const answers = (of: string, conclusion: string, log = "", status = "completed") => {
		const { runs } = read();
		write({ runs: { ...runs, [of]: { databaseId: 7, attempt: 1, ...runs[of], status, conclusion } }, log });
	};

	const look = (attempt = 1): Result => {
		const run = path.join(folder, `ci-${attempt}`);
		fs.mkdirSync(run, { recursive: true });
		fs.writeFileSync(jobFile(run), JSON.stringify({ ...EXAMPLE_JOB, step: "ci", try: attempt, worktree }));
		execFileSync(process.execPath, [scriptFile("ci"), run], { env, stdio: "pipe" });
		return JSON.parse(fs.readFileSync(resultFile(run), "utf8"));
	};
	const tenLooks = (attempt = 1) => [...new Set(Array.from({ length: 10 }, () => look(attempt).outcome))];

	return {
		folder, origin, worktree, git, clone, commit, answers, look, tenLooks,
		reruns: () => read().reruns,
		pushes: () => fs.readFileSync(pushes, "utf8").split("\n").filter(Boolean).length,
		onGitHub: () => git(origin, "rev-parse", EXAMPLE_JOB.branch),
	};
}

test("ten looks push a commit once, and each new commit again without its old answer", (context) => {
	const { worktree, commit, answers, look, tenLooks, pushes, reruns, onGitHub } = world(context);
	const first = commit(worktree, "first");
	// GitHub has no run yet just after the push.
	assert.deepEqual(tenLooks(), ["wait"]);
	assert.equal(onGitHub(), first);
	assert.equal(pushes(), 1);
	answers(first, "", "", "in_progress");
	assert.equal(look().outcome, "wait");
	answers(first, "success");
	assert.deepEqual(tenLooks(), ["green"]);
	assert.equal(pushes(), 1);

	const second = commit(worktree, "second");
	assert.equal(look().outcome, "wait");
	assert.equal(onGitHub(), second);
	assert.equal(pushes(), 2);
	assert.equal(reruns(), 0);
});

test("a test that fails is red with its name", (context) => {
	const { worktree, commit, answers, look, reruns } = world(context);
	answers(commit(worktree, "bug"), "failure", "test\tTest\t2027-01-01T00:00:00Z ---- cursor_blinks stdout ----\ntest\tTest\t2027-01-01T00:00:00Z test result: FAILED.");
	const { outcome, text } = look();
	assert.equal(outcome, "red");
	assert.match(text, /cursor_blinks/);
	assert.equal(reruns(), 0);
});

test("broken CI is run again once for each try", (context) => {
	const { worktree, commit, answers, look, tenLooks, reruns } = world(context);
	const first = commit(worktree, "first");
	answers(first, "failure", NETWORK_GONE);
	assert.deepEqual(tenLooks(), ["wait"]);
	assert.equal(reruns(), 1);
	answers(first, "failure", NETWORK_GONE);
	assert.equal(look().outcome, "broken");
	assert.equal(reruns(), 1);

	// The user let the ticket go on.
	assert.deepEqual(tenLooks(2), ["wait"]);
	assert.equal(reruns(), 2);
	answers(first, "success");
	assert.equal(look(2).outcome, "green");
});

test("commits on GitHub that the worktree does not have are refused and stay", (context) => {
	const { folder, worktree, git, clone, commit, look, onGitHub } = world(context);
	commit(worktree, "ours");
	look();
	const other = path.join(folder, "other");
	clone(other);
	git(other, "reset", "-q", "--hard", `origin/${EXAMPLE_JOB.branch}`);
	const theirs = commit(other, "theirs");
	git(other, "push", "-q", "origin", EXAMPLE_JOB.branch);

	// Also with nothing new here, and with a commit of our own.
	for (const work of [undefined, "ours too"]) {
		if (work) commit(worktree, work);
		const { outcome, text } = look();
		assert.equal(outcome, "refused");
		assert.match(text, /commits on .* that the worktree does not have/);
		assert.equal(onGitHub(), theirs);
	}
});

test("a push that GitHub does not take is refused with what it said", (context) => {
	const { origin, worktree, commit, look } = world(context);
	commit(worktree, "work");
	fs.writeFileSync(path.join(origin, "hooks/pre-receive"), "#!/bin/sh\necho 'protected branch' >&2\nexit 1\n", { mode: 0o755 });
	const { outcome, text } = look();
	assert.equal(outcome, "refused");
	assert.match(text, /does not take the push[\s\S]*protected branch/);
});
