// The real script with real git, in a copy of the engine. Only GitHub is played.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test, type TestContext } from "node:test";
import { type Job, jobFile, type PastRun, resultFile } from "../agreement.ts";

const SOURCE = path.resolve(import.meta.dirname, "../..");
const BRANCH = "ticket/7-the-cursor-blinks";

type Request = { state: string; title: string; body: string; headRefOid: string; url: string };
type Check = { name: string; bucket: string; link: string; required: boolean };
type GitHub = { request?: Request; checks: Check[]; asked: string[]; comments: { author: { login: string }; body: string; createdAt: string }[] };

/** A `gh` that keeps one pull request in a file. */
const PLAYED_GH = `#!/usr/bin/env node
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const file = process.env.HOME + "/github.json";
const github = JSON.parse(fs.readFileSync(file, "utf8"));
const args = process.argv.slice(2);
const after = (name) => args[args.indexOf(name) + 1];
const what = args.slice(0, 2).join(" ");
github.asked.push(what);
if (what === "api user") console.log("AfterTheLastRebuild");
const issue = { labels: { nodes: [] }, blockedBy: { nodes: [] }, subIssues: { totalCount: 0 }, comments: { nodes: github.comments }, projectItems: { nodes: [] } };
if (what === "api graphql") console.log(JSON.stringify({ data: { repository: { issue } } }));
if (args[1].endsWith("/issues/7/comments")) github.comments.push({ author: { login: "AfterTheLastRebuild" }, body: after("-f").slice("body=".length), createdAt: new Date().toISOString() });
if (what === "pr list") console.log(JSON.stringify(github.request ? [github.request] : []));
if (what === "pr create") github.request = { state: "OPEN", title: after("--title"), body: after("--body"), url: "https://github.test/pull/1", headRefOid: execFileSync("git", ["rev-parse", after("--head")]).toString().trim() };
if (what === "pr edit") Object.assign(github.request, { title: after("--title"), body: after("--body") });
if (what === "pr reopen") github.request.state = "OPEN";
if (what === "pr checks") {
	const listed = github.checks.filter((check) => check.required || !args.includes("--required"));
	if (listed.length || !args.includes("--required")) console.log(JSON.stringify(listed));
	else {
		console.error("no required checks reported on the 'ticket' branch");
		process.exitCode = 1;
	}
}
fs.writeFileSync(file, JSON.stringify(github));
`;

function setUp(context: TestContext) {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), "engine-"));
	context.after(() => fs.rmSync(home, { recursive: true, force: true }));
	const [origin, repo, tree] = ["origin", "repo", "tree"].map((name) => path.join(home, name));
	const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: home, PATH: `${home}/bin:${process.env.PATH}` };
	const git = (folder: string, ...args: string[]) => execFileSync("git", args, { cwd: folder, env, encoding: "utf8" }).trim();
	const commit = (folder: string, file: string, text: string) => {
		fs.writeFileSync(path.join(folder, file), text);
		git(folder, "add", file);
		git(folder, "commit", "-qm", file);
	};

	fs.mkdirSync(path.join(home, "bin"));
	fs.writeFileSync(path.join(home, "bin/gh"), PLAYED_GH, { mode: 0o755 });
	git(home, "config", "--global", "user.email", "after@thelastrebuild.net");
	git(home, "config", "--global", "user.name", "AfterTheLastRebuild");
	git(home, "init", "-q", "--bare", "-b", "main", origin);
	git(home, "clone", "-q", origin, repo);
	for (const folder of ["engine", ".pi/extensions/tickets"]) fs.cpSync(path.join(SOURCE, folder), path.join(repo, folder), { recursive: true });
	commit(repo, "shared", "start\n");
	git(repo, "push", "-q", "origin", "main");
	git(repo, "worktree", "add", "-q", tree, "-b", BRANCH);
	commit(tree, "shared", "ticket\n");
	git(tree, "push", "-q", "origin", BRANCH);

	const file = path.join(home, "github.json");
	const github = (): GitHub => JSON.parse(fs.readFileSync(file, "utf8"));
	const play = (news: Partial<GitHub>) => fs.writeFileSync(file, JSON.stringify({ ...github(), ...news }));
	fs.writeFileSync(file, JSON.stringify({ checks: [], asked: [], comments: [] }));

	let tries = 0;
	/** A try of the step, which can look more than once. */
	const newTry = (job: Partial<Job> = {}) => {
		const run = path.join(home, `pull-request-${++tries}`);
		fs.mkdirSync(run);
		const ticket = { number: 7, title: "The cursor blinks" };
		fs.writeFileSync(jobFile(run), JSON.stringify({ ticket, step: "pull-request", try: 1, branch: BRANCH, worktree: tree, runs: [], ...job }));
		return () => {
			execFileSync("node", [path.join(repo, "engine/steps/pull-request.ts"), run], { cwd: repo, env });
			return JSON.parse(fs.readFileSync(resultFile(run), "utf8")) as { outcome: string; text: string };
		};
	};
	const asked = (what: string) => github().asked.filter((one) => one === what).length;
	return { origin, repo, tree, git, commit, github, play, newTry, asked };
}

const ran = (agent: string, outcome: string, text: string): PastRun => ({ step: agent, try: 1, agent, outcome, text });
const check = (bucket: string, run = 1): Check => ({ name: "test", bucket, link: `https://github.test/actions/runs/${run}/job/1`, required: true });
const extra = (bucket: string, run = 9): Check => ({ ...check(bucket, run), name: "extra", required: false });
const app = (bucket: string, required = false): Check => ({ name: "app", bucket, link: "https://app.test/1", required });

test("ten looks give one pull request, whose text names the review and every repair since it", (context) => {
	const { github, newTry, asked } = setUp(context);
	const runs = [ran("builder", "built", "First build."), ran("reviewer", "high", "Old review."), ran("builder", "built", "Old repair."), ran("reviewer", "good", "Try the cursor."), ran("builder", "built", "Repaired red CI.")];
	const first = newTry({ runs });
	for (let looks = 0; looks < 10; looks++) assert.equal(first().outcome, "wait");
	assert.equal(asked("pr create"), 1);
	assert.equal(asked("pr edit"), 0);
	assert.equal(github().request!.title, "Ticket 7: The cursor blinks");
	assert.equal(github().request!.body, "Try the cursor.\n\nRepaired red CI.\n\nCloses #7");

	const later = newTry({ runs: [...runs, ran("builder", "question", "Which file?"), ran("builder", "built", "Solved the collision.")] });
	later();
	later();
	assert.equal(github().request!.body, "Try the cursor.\n\nRepaired red CI.\n\nSolved the collision.\n\nCloses #7");
	assert.equal(asked("pr edit"), 1);
});

test("no link while a required check runs or is not there yet, and a failed check is told while another runs", (context) => {
	const { play, newTry } = setUp(context);
	const look = newTry();
	look();
	for (const checks of [[], [extra("pass")], [check("pending"), extra("pass")]]) {
		play({ checks });
		assert.deepEqual(look(), { outcome: "wait", text: "" }, JSON.stringify(checks));
	}
	for (const checks of [[check("fail"), extra("pending")], [check("pending"), extra("cancel")], [check("pass"), app("fail")]]) {
		play({ checks });
		const failed = look();
		assert.equal(failed.outcome, "failed", JSON.stringify(checks));
		assert.match(failed.text, new RegExp(`failed: "${checks.find(({ bucket }) => bucket === "fail" || bucket === "cancel")!.name}"\\.`));
	}
});

test("the link names what still runs, comes once, and a later failure is told", (context) => {
	const { play, newTry, github } = setUp(context);
	const look = newTry();
	look();
	play({ checks: [check("pass"), extra("pending")] });
	const ready = look();
	assert.equal(ready.outcome, "wait");
	assert.match(ready.text, /you can merge it(.|\n)*"extra"(.|\n)*pull\/1/);
	play({ checks: [check("pass"), extra("pass")] });
	// The same text is not said twice under the ticket.
	assert.deepEqual(look(), ready);
	play({ checks: [check("pass"), extra("fail")] });
	assert.equal(look().outcome, "failed");
	assert.ok(!github().asked.includes("pr merge"));
});

test("after the user let it go on, a failed app check that is not required is named beside the link", (context) => {
	const { play, newTry, asked } = setUp(context);
	newTry()();
	play({ checks: [check("pass"), app("fail")] });
	const again = newTry({ answer: "" });
	const ready = again();
	assert.equal(ready.outcome, "wait");
	assert.match(ready.text, /you can merge it(.|\n)*"app"/);
	assert.equal(asked("run rerun"), 0);
	// A new failure is not one that the user has seen.
	play({ checks: [check("pass"), { ...app("fail"), link: "https://app.test/2" }] });
	assert.equal(again().outcome, "failed");
});

test("after the user let it go on, a failed required app check is told again, with why", (context) => {
	const { play, newTry, asked } = setUp(context);
	newTry()();
	play({ checks: [app("fail", true), extra("fail", 2)] });
	const failed = newTry({ answer: "" })();
	assert.equal(failed.outcome, "failed");
	assert.match(failed.text, /"app"(.|\n)*can not run "app" again/);
	assert.equal(asked("run rerun"), 1);
});

for (const required of [true, false]) {
	test(`a failed app check that is ${required ? "" : "not "}required, with a link like a run of GitHub Actions, is not run again`, (context) => {
		const { play, newTry, asked } = setUp(context);
		newTry()();
		const link = "https://app.stepsecurity.test/github/owner/repo/actions/runs/1";
		play({ checks: [check("pass"), { ...app("fail", required), link }] });
		const result = newTry({ answer: "" })();
		assert.equal(result.outcome, required ? "failed" : "wait");
		assert.match(result.text, required ? /can not run "app" again/ : /Failed, and not required: "app"/);
		assert.equal(asked("run rerun"), 0);
	});
}

test("a run that still goes is run again only when it ended", (context) => {
	const { play, newTry, asked } = setUp(context);
	newTry()();
	const sibling = { ...extra("pending", 1), name: "sibling" };
	play({ checks: [check("fail"), sibling] });
	const again = newTry({ answer: "" });
	assert.deepEqual(again(), { outcome: "wait", text: "" });
	assert.equal(asked("run rerun"), 0);
	play({ checks: [check("fail"), { ...sibling, bucket: "pass" }] });
	again();
	again();
	assert.equal(asked("run rerun"), 1);
});

test("a failed check is run again once, only after the user let it go on", (context) => {
	const { play, newTry, asked } = setUp(context);
	const first = newTry();
	first();
	play({ checks: [check("fail")] });
	const failed = first();
	assert.equal(failed.outcome, "failed");
	assert.match(failed.text, /"test"/);
	assert.equal(asked("run rerun"), 0);

	const again = newTry({ answer: "" });
	// GitHub still gives the old check for a while.
	assert.equal(again().outcome, "wait");
	assert.equal(again().outcome, "wait");
	assert.equal(asked("run rerun"), 1);
	play({ checks: [check("fail", 2)] });
	assert.equal(again().outcome, "failed");
	assert.equal(asked("run rerun"), 1);
	// Also when another check fails than the one that was run again.
	play({ checks: [check("pass", 2), { ...check("fail", 2), name: "other" }] });
	assert.equal(again().outcome, "failed");
	assert.equal(asked("run rerun"), 1);
});

test("a pull request that the user closed is reopened once, only after the user let it go on", (context) => {
	const { play, newTry, github, asked } = setUp(context);
	const first = newTry();
	first();
	const close = () => play({ request: { ...github().request!, state: "CLOSED" } });
	close();
	const failed = first();
	assert.equal(failed.outcome, "failed");
	assert.match(failed.text, /You closed/);

	const again = newTry({ answer: "" });
	assert.equal(again().outcome, "wait");
	assert.equal(github().request!.state, "OPEN");
	close();
	assert.equal(again().outcome, "failed");
	assert.equal(asked("pr reopen"), 1);
});

test("a collision with main names the files", (context) => {
	const { repo, git, commit, newTry } = setUp(context);
	const look = newTry();
	look();
	commit(repo, "shared", "main\n");
	git(repo, "push", "-q", "origin", "main");
	const collides = look();
	assert.equal(collides.outcome, "collides");
	assert.match(collides.text, /in shared\./);
});

test("after the merge the ticket is closed, worktree and branch are gone, and it stays merged", (context) => {
	const { origin, repo, tree, git, play, newTry, github, asked } = setUp(context);
	const look = newTry();
	look();
	play({ request: { ...github().request!, state: "MERGED" } });

	assert.equal(look().outcome, "merged");
	assert.equal(asked("issue close"), 1);
	assert.ok(!fs.existsSync(tree));
	assert.equal(git(repo, "branch", "--list", BRANCH), "");
	assert.equal(git(origin, "branch", "--list", BRANCH), "");
	assert.equal(look().outcome, "merged");
	assert.deepEqual(github().comments, []);
});

for (const where of ["in the worktree", "on GitHub"]) {
	test(`a commit only ${where} that was not merged keeps worktree and branches, and is said once`, (context) => {
		const { origin, repo, tree, git, commit, play, newTry, github, asked } = setUp(context);
		const look = newTry();
		look();
		commit(tree, "later", "later\n");
		const later = git(tree, "rev-parse", "HEAD");
		if (where === "on GitHub") {
			git(tree, "push", "-q", "origin", BRANCH);
			git(tree, "reset", "-q", "--hard", "HEAD~1");
		}
		play({ request: { ...github().request!, state: "MERGED" } });

		assert.equal(look().outcome, "merged");
		assert.equal(look().outcome, "merged");
		assert.equal(asked("issue close"), 2);
		assert.ok(fs.existsSync(tree));
		assert.notEqual(git(repo, "branch", "--list", BRANCH), "");
		assert.equal(git(origin, "rev-parse", BRANCH), where === "on GitHub" ? later : git(tree, "rev-parse", "HEAD~1"));
		if (where === "in the worktree") assert.equal(git(repo, "rev-parse", BRANCH), later);
		assert.equal(github().comments.length, 1);
		assert.ok(github().comments[0].body.includes(`\`${BRANCH}\``));
		assert.ok(github().comments[0].body.includes("`~/tree`"));
	});
}

test("worktree and branches are gone when more was merged than the branch here has", (context) => {
	const { origin, repo, tree, git, commit, play, newTry, github } = setUp(context);
	const look = newTry();
	look();
	commit(tree, "more", "more\n");
	git(tree, "push", "-q", "origin", BRANCH);
	const head = git(tree, "rev-parse", "HEAD");
	git(tree, "reset", "-q", "--hard", "HEAD~1");
	play({ request: { ...github().request!, state: "MERGED", headRefOid: head } });

	assert.equal(look().outcome, "merged");
	assert.ok(!fs.existsSync(tree));
	assert.equal(git(repo, "branch", "--list", BRANCH), "");
	assert.equal(git(origin, "branch", "--list", BRANCH), "");
	assert.deepEqual(github().comments, []);
});
