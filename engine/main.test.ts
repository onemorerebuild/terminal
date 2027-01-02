// The real engine with real units of `systemd`, in a copy of the repository. Only GitHub and the steps are played.
import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test, type TestContext } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { project } from "../.pi/extensions/tickets/github.ts";
import { ticketTemplate } from "../.pi/extensions/tickets/templates.ts";
import type { Job } from "./agreement.ts";

const SOURCE = path.resolve(import.meta.dirname, "..");
const BODY = ticketTemplate("Task").parts.filter((part) => part.neverNone).map(({ name }) => `## ${name}\n\nIt.`).join("\n\n");

/** Names that are nowhere in the engine. */
const FLOW = `
name: test
column: Motor
look_every_seconds: 0.3
steps:
  first: { script: played, next: { on: second } }
  second:
    agent: someone
    skills: []
    model: { Simple: a, Light: b, Normal: c, Heavy: d }
    at_most: 2
    next: { on: third, ask: user }
  third: { script: played, next: { on: done, back: second } }
`;

/** Gives its outcomes in order, one for each start. \`hold\` waits for a file, and \`crash\` gives no result. */
const PLAYED_STEP = `
import * as fs from "node:fs";
const run = process.argv[2];
const job = JSON.parse(fs.readFileSync(run + "/job.json", "utf8"));
const home = process.env.HOME;
const name = job.ticket.number + "-" + job.step;
const started = fs.existsSync(home + "/started") ? fs.readFileSync(home + "/started", "utf8").split("\\n").filter((line) => line.startsWith(name + "-")).length : 0;
fs.appendFileSync(home + "/started", name + "-" + job.try + "\\n");
let outcome = JSON.parse(fs.readFileSync(home + "/plan.json", "utf8"))[name]?.[started] ?? "on";
if (outcome.startsWith("hold ")) {
	while (!fs.existsSync(home + "/go")) await new Promise((done) => setTimeout(done, 20));
	outcome = outcome.slice(5);
}
if (outcome === "crash") process.exit(1);
fs.writeFileSync(run + "/result.json.part", JSON.stringify({ outcome, text: "said by " + name }));
fs.renameSync(run + "/result.json.part", run + "/result.json");
`;

const PLAYED_GH = `#!${process.execPath}
const fs = require("node:fs");
const home = process.env.HOME;
const args = process.argv.slice(2);
const given = (name) => args.find((arg) => arg.startsWith(name + "="))?.slice(name.length + 1);
const github = JSON.parse(fs.readFileSync(home + "/github.json", "utf8"));
if (github.down) { console.error("no connection"); process.exit(1); }
const commentsOf = (number) => fs.existsSync(home + "/comments-" + number) ? fs.readFileSync(home + "/comments-" + number, "utf8").trim().split("\\n").map((line) => JSON.parse(line)) : [];
const issue = (number) => ({ number, title: "Ticket " + number, body: github.cards[number].body ?? github.body, author: { login: ${JSON.stringify(project.agent)} }, issueType: { name: "Task" }, labels: { nodes: [{ name: "tools" }, { name: "difficulty: Light" }] }, subIssues: { totalCount: 0 }, blockedBy: { nodes: [] }, parent: null, projectItems: { nodes: [] }, comments: { nodes: commentsOf(number) } });
const status = ({ column, since }) => ({ name: column, updatedAt: since });
const comment = args[1].match(/issues\\/(\\d+)\\/comments/);
if (comment) {
	if (github.refusesCommentOn === Number(comment[1]) || github.cards[comment[1]].deleted) { console.error("refused"); process.exit(1); }
	fs.appendFileSync(home + "/comments-" + comment[1], JSON.stringify({ author: { login: ${JSON.stringify(project.agent)} }, body: given("body"), createdAt: new Date().toISOString() }) + "\\n");
} else if (given("number")) console.log(JSON.stringify({ data: { repository: { issue: issue(Number(given("number"))) } } }));
else {
	const nodes = Object.entries(github.cards).filter(([, card]) => card.column === "Motor" && !card.closed && !card.deleted).map(([number, card]) => ({ fieldValueByName: status(card), content: issue(Number(number)) }));
	const asked = [...given("query").matchAll(/t(\\d+): issue/g)].map(([, number]) => number);
	const errors = asked.filter((number) => github.cards[number].deleted).map((number) => ({ type: "NOT_FOUND", path: ["repository", "t" + number] }));
	if (github.forbidden) errors.push({ type: "FORBIDDEN", path: ["repository", "t" + asked[0]] });
	const repository = Object.fromEntries(asked.map((number) => ["t" + number, github.cards[number].deleted ? null : { state: github.cards[number].closed ? "CLOSED" : "OPEN", projectItems: { nodes: [{ project: { number: ${project.board} }, fieldValueByName: status(github.cards[number]) }] } }]));
	console.log(JSON.stringify({ data: { organization: { projectV2: { field: { options: [{ id: "1", name: "Motor" }] }, items: { nodes, pageInfo: { hasNextPage: false } } } }, repository }, ...(errors.length && { errors }) }));
	if (errors.length) { console.error("gh: Could not resolve it."); process.exit(1); }
}
`;

/** With the file `slow` a run starts a second after it was asked, as on a slow computer, and with `broken` it does not start. */
const PLAYED_SYSTEMD_RUN = `#!/bin/sh
echo asked >> "$HOME/asked"
[ -e "$HOME/slow" ] && sleep 1
[ -e "$HOME/broken" ] && echo "no bus" >&2 && exit 1
exec ${execFileSync("which", ["systemd-run"], { encoding: "utf8" }).trim()} "$@"
`;

type Card = { column: string; since: string; closed?: boolean; deleted?: boolean; body?: string };
type GitHub = { cards: Record<number, Card>; body: string; down?: boolean; forbidden?: boolean; refusesCommentOn?: number };

let made = 0;

function setUp(context: TestContext, tickets = 1) {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "engine-"));
	const [repo, home, bin] = ["repo", "home", "bin"].map((name) => path.join(folder, name));
	for (const made of [home, bin]) fs.mkdirSync(made);
	for (const part of ["engine", ".pi"]) fs.cpSync(path.join(SOURCE, part), path.join(repo, part), { recursive: true });
	fs.mkdirSync(path.join(repo, "engine/profiles"), { recursive: true });
	fs.writeFileSync(path.join(repo, "engine/profiles/someone.md"), "");
	for (const program of ["steps/played.ts", "agent.ts"]) fs.writeFileSync(path.join(repo, "engine", program), PLAYED_STEP);
	fs.writeFileSync(path.join(bin, "gh"), PLAYED_GH, { mode: 0o755 });
	fs.writeFileSync(path.join(bin, "systemd-run"), PLAYED_SYSTEMD_RUN, { mode: 0o755 });
	const env = { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}` };
	const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false", ...args], { cwd: repo, env });
	git("init", "-q");
	git("commit", "-q", "--allow-empty", "-m", "start");

	// The names of units are of the whole computer, where the real engine can run.
	const numbers = Array.from({ length: tickets }, () => process.pid * 1000 + ++made);
	const flowFile = path.join(folder, "flow.yaml");
	fs.writeFileSync(flowFile, FLOW);
	const replace = (file: string, text: string) => {
		fs.writeFileSync(`${file}.part`, text);
		fs.renameSync(`${file}.part`, file);
	};
	const github = (): GitHub => JSON.parse(fs.readFileSync(path.join(home, "github.json"), "utf8"));
	const play = (news: Partial<GitHub>) => replace(path.join(home, "github.json"), JSON.stringify({ ...github(), ...news }));
	const card = (number: number, news: Partial<Card>) => play({ cards: { ...github().cards, [number]: { ...github().cards[number], ...news } } });
	fs.writeFileSync(path.join(home, "github.json"), JSON.stringify({ body: BODY, cards: {} }));
	for (const number of numbers) card(number, { column: "Motor", since: "2027-01-01T00:00:00Z" });
	const plan = (outcomes: Record<string, string[]>) => replace(path.join(home, "plan.json"), JSON.stringify(outcomes));
	plan({});

	const main = path.join(repo, "engine/main.ts");
	const engines: ChildProcess[] = [];
	const startEngine = () => {
		const log = fs.openSync(path.join(folder, "log"), "a");
		const engine = spawn(process.execPath, [main, flowFile], { env, stdio: ["ignore", log, log] });
		fs.closeSync(log);
		engines.push(engine);
		return engine;
	};
	const kill = async (engine: ChildProcess) => {
		if (engine.exitCode !== null || engine.signalCode !== null) return;
		const gone = new Promise((done) => engine.once("exit", done));
		engine.kill("SIGKILL");
		await gone;
	};
	const command = (...args: string[]) => {
		const { stdout, stderr, status } = spawnSync(process.execPath, [main, ...args], { env, encoding: "utf8", timeout: 10_000 });
		return { said: stdout + stderr, status };
	};
	const read = (file: string) => (fs.existsSync(path.join(home, file)) ? fs.readFileSync(path.join(home, file), "utf8").split("\n").filter(Boolean) : []);
	/** The starts of the steps of a ticket, in order, such as `second-1`. */
	const started = (number: number) => read("started").filter((line) => line.startsWith(`${number}-`)).map((line) => line.slice(`${number}-`.length));
	const comments = (number: number): string[] => read(`comments-${number}`).map((line) => JSON.parse(line).body);
	const jobOf = (number: number, run: string): Job => JSON.parse(fs.readFileSync(path.join(home, ".worktrees/terminal-engine/runs", String(number), run, "job.json"), "utf8"));
	const until = async (holds: () => boolean) => {
		for (const end = Date.now() + 20_000; !holds(); await pause(50))
			assert.ok(Date.now() < end, `It did not happen in 20 seconds.\n${command("status").said}\n${fs.readFileSync(path.join(folder, "log"), "utf8")}`);
	};
	/** Long enough for a few looks. */
	const looks = () => pause(1500);

	context.after(async () => {
		await Promise.all(engines.map(kill));
		for (const number of numbers) execFileSync("systemctl", ["--user", "stop", `terminal-engine-${number}-*`]);
		fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
	});
	return { numbers, flowFile, home, play, card, plan, startEngine, kill, command, started, comments, jobOf, until, looks, read, go: () => fs.writeFileSync(path.join(home, "go"), ""), putBack: (number: number) => card(number, { since: new Date(Date.now() + 1000).toISOString() }) };
}

test("killed again and again, every try starts once and everything is said once", async (context) => {
	const { numbers, plan, startEngine, kill, command, started, comments, until } = setUp(context, 2);
	const [one, two] = numbers;
	plan({ [`${one}-third`]: ["back"], [`${two}-second`]: ["ask"] });
	for (let time = 0; time < 25; time++) {
		const engine = startEngine();
		await pause(150 + time * 25);
		await kill(engine);
	}
	startEngine();
	await until(() => command("status").said.includes(`#${one} third, try 2`) && command("status").said.includes(": done") && comments(two).length > 0);
	assert.deepEqual(started(one), ["first-1", "second-1", "third-1", "second-2", "third-2"]);
	assert.deepEqual(started(two), ["first-1", "second-1"]);
	assert.equal(comments(two).length, 1);
});

test("killed each time before its run started, a try still starts once and does not count as gone", async (context) => {
	const { numbers: [number], home, startEngine, kill, command, started, comments, read, until } = setUp(context);
	fs.writeFileSync(path.join(home, "slow"), "");
	for (let time = 1; time <= 3; time++) {
		const engine = startEngine();
		await until(() => read("asked").length === time);
		await kill(engine);
	}
	fs.rmSync(path.join(home, "slow"));
	startEngine();
	await until(() => command("status").said.includes(": done") || comments(number).length > 0);
	assert.deepEqual(comments(number), []);
	await pause(1500);
	assert.deepEqual(started(number), ["first-1", "second-1", "third-1"]);
});

test("a run that systemd does not start is asked once each look, until it starts", async (context) => {
	const { numbers: [number], home, flowFile, startEngine, command, started, comments, read, until } = setUp(context);
	fs.writeFileSync(flowFile, FLOW.replace("0.3", "2"));
	fs.writeFileSync(path.join(home, "broken"), "");
	startEngine();
	await until(() => read("asked").length === 1 && command("status").said.includes("went wrong, and is tried again. no bus"));
	await pause(1000);
	assert.equal(read("asked").length, 1);
	await until(() => read("asked").length === 3);
	fs.rmSync(path.join(home, "broken"));
	await until(() => command("status").said.includes(": done"));
	assert.deepEqual([started(number), comments(number)], [["first-1", "second-1", "third-1"], []]);
});

test("a ticket with the user goes on after it is put back, and after an answer, one try each time", async (context) => {
	const { numbers: [number], plan, startEngine, command, started, comments, jobOf, putBack, until, looks } = setUp(context);
	plan({ [`${number}-second`]: ["ask", "ask", "ask"] });
	startEngine();
	await until(() => comments(number).length === 1);
	assert.match(comments(number)[0], /`second` gave `ask`[\s\S]*said by \d+-second[\s\S]*out of the column `Motor` and back[\s\S]*`devenv shell -- node engine\/main\.ts again \d+ "<answer>"`/);
	await until(() => /second, try 1, since 20\S+: waits for you/.test(command("status").said));

	await pause(1000);
	putBack(number);
	await until(() => comments(number).length === 2);
	assert.equal(jobOf(number, "second-2").answer, "");
	await looks();
	assert.deepEqual(started(number), ["first-1", "second-1", "second-2"]);

	// Over its `at_most` of 2, because the user says so.
	assert.equal(command("again", String(number), "Slow.").status, 0);
	await until(() => comments(number).length === 3);
	assert.equal(jobOf(number, "second-3").answer, "Slow.");
	assert.equal(command("again", String(number)).status, 0);
	await until(() => started(number).includes("third-1"));
	assert.deepEqual(started(number), ["first-1", "second-1", "second-2", "second-3", "second-4", "third-1"]);
	const refused = command("again", String(number), "Late.");
	assert.deepEqual([refused.status, /does not wait for you/.test(refused.said)], [1, true]);
});

test("a run that crashes is tried once more, and a step at its at_most goes to the user", async (context) => {
	const { numbers, plan, startEngine, started, comments, until } = setUp(context, 2);
	const [crashes, returns] = numbers;
	plan({ [`${crashes}-first`]: ["crash", "crash"], [`${returns}-third`]: ["back", "back"] });
	startEngine();
	await until(() => comments(crashes).length === 1 && comments(returns).length === 1);
	assert.deepEqual(started(crashes), ["first-1", "first-1"]);
	assert.match(comments(crashes)[0], /stopped twice without a result/);
	assert.deepEqual(started(returns), ["first-1", "second-1", "third-1", "second-2", "third-2"]);
	assert.match(comments(returns)[0], /`second` was already tried 2 times[\s\S]*`third` gave `back`/);
});

test("out of the column nothing new starts until it is back, and a closed ticket only goes on waiting", async (context) => {
	const { numbers, plan, card, startEngine, command, started, comments, go, until, looks } = setUp(context, 4);
	const [dragged, closed, waits, waitsOutside] = numbers;
	plan({
		[`${dragged}-first`]: ["hold on"],
		[`${closed}-first`]: ["hold on"],
		[`${waits}-first`]: ["wait", "hold wait", "wait"],
		[`${waitsOutside}-first`]: ["wait", "hold wait"],
	});
	startEngine();
	await until(() => started(dragged).length + started(closed).length === 2 && started(waits).length === 2 && started(waitsOutside).length === 2);
	card(dragged, { column: "Next" });
	card(waitsOutside, { column: "Next" });
	card(closed, { closed: true });
	card(waits, { column: "Done", closed: true });
	go();
	await until(() => started(waits).length === 4);
	await looks();
	assert.deepEqual([started(dragged), started(closed), started(waitsOutside)], [["first-1"], ["first-1"], ["first-1", "first-1"]]);
	// It gave `on` at its last look, and is closed.
	assert.equal(started(waits).length, 4);
	assert.equal(comments(waits).length, 1);
	const { said } = command("status");
	assert.match(said, new RegExp(`#${dragged} second, try 1, since 20\\S+: waits for you to put it back`));
	assert.match(said, new RegExp(`#${closed} second, try 1, since 20\\S+: waits for nothing, it is closed`));

	for (const number of [dragged, waitsOutside]) card(number, { column: "Motor", since: new Date().toISOString() });
	await until(() => command("status").said.split(": done").length === 3);
	assert.deepEqual(started(dragged), ["first-1", "second-1", "third-1"]);
});

test("a ticket that waits looks again in time, also when other runs end all the while", async (context) => {
	const { numbers: [waits, busy], flowFile, plan, startEngine, started, until } = setUp(context, 2);
	fs.writeFileSync(flowFile, FLOW.replace("0.3", "3").replace("at_most: 2", "at_most: 1000"));
	plan({ [`${waits}-first`]: ["wait"], [`${busy}-third`]: Array(1000).fill("back") });
	startEngine();
	await until(() => started(waits).length > 1);
	// Each of these starts came after the end of another run, within one regular look.
	assert.ok(started(busy).length >= 3, String(started(busy)));
});

test("without an answer of GitHub nothing starts, and one ticket that goes wrong stops no others", async (context) => {
	const { numbers, plan, play, startEngine, command, started, go, until, looks } = setUp(context, 2);
	const [good, bad] = numbers;
	plan({ [`${good}-first`]: ["hold on"], [`${bad}-first`]: ["hold unknown"] });
	startEngine();
	await until(() => started(good).length + started(bad).length === 2);
	play({ down: true });
	go();
	await looks();
	assert.equal(started(good).length, 1);
	assert.match(command("status").said, /GitHub gives no answer, so nothing new starts\. no connection/);

	play({ down: false, refusesCommentOn: bad });
	await until(() => command("status").said.includes(": done"));
	assert.match(command("status").said, new RegExp(`#${bad} first, .*went wrong, and is tried again\\. refused`));
});

test("a deleted ticket stands still and says so, and the others go on", async (context) => {
	const { numbers, plan, play, card, startEngine, command, started, go, until, looks } = setUp(context, 3);
	const [runs, asks, good] = numbers;
	plan({ [`${runs}-first`]: ["hold on"], [`${asks}-first`]: ["ask"] });
	card(good, { column: "Next" });
	startEngine();
	await until(() => started(runs).length === 1 && command("status").said.includes("waits for you"));
	card(runs, { deleted: true });
	card(asks, { deleted: true });
	card(good, { column: "Motor" });
	await until(() => started(good).length === 3);
	go();
	await until(() => command("status").said.includes(": done"));
	await looks();
	for (const number of [runs, asks])
		assert.match(command("status").said, new RegExp(`#${number} first, try 1, since 20\\S+: waits for nothing, GitHub does not have it any more`));
	assert.deepEqual([started(runs), started(asks)], [["first-1"], ["first-1"]]);

	play({ forbidden: true });
	await until(() => command("status").said.includes("GitHub gives no answer, so nothing new starts."));
});

test("a refused Not built stops no others, and is said once when GitHub takes it again", async (context) => {
	const { numbers, play, card, startEngine, command, started, comments, until, looks } = setUp(context, 2);
	const [empty, good] = numbers;
	card(empty, { body: "" });
	play({ refusesCommentOn: empty });
	startEngine();
	await until(() => started(good).length === 3);
	assert.match(command("status").said, new RegExp(`#${empty} not started, since \\S+: waits for a repair of the ticket: it has no text.*The comment "Not built" failed\\. refused`));
	play({ refusesCommentOn: undefined });
	await until(() => comments(empty).length > 0);
	await looks();
	assert.equal(comments(empty).length, 1);
	assert.doesNotMatch(command("status").said, /failed/);
});

test("with a wrong flow no new ticket starts, and those that started go on with their own", async (context) => {
	const { numbers, flowFile, plan, play, card, startEngine, command, started, go, until } = setUp(context, 2);
	const [old, fresh] = numbers;
	plan({ [`${old}-first`]: ["hold on"] });
	card(fresh, { column: "Next" });
	startEngine();
	await until(() => started(old).length === 1);
	fs.writeFileSync(flowFile, FLOW.replace("on: second", "on: elsewhere"));
	await until(() => command("status").said.includes("The flow is wrong"));
	card(fresh, { column: "Motor" });
	go();
	await until(() => command("status").said.includes(": done"));
	assert.deepEqual(started(old), ["first-1", "second-1", "third-1"]);
	assert.deepEqual(started(fresh), []);
	assert.match(command("status").said, /The flow is wrong, so no new ticket starts:\n  step first: on goes to elsewhere/);

	play({ body: "" });
	fs.writeFileSync(flowFile, FLOW);
	await until(() => new RegExp(`#${fresh} not started, since 2027-01-01T00:00:00Z: waits for a repair of the ticket: it has no text`).test(command("status").said));
	play({ body: BODY });
	await until(() => started(fresh).length === 3);
});

test("a second engine refuses to start, until the first is gone", async (context) => {
	const { numbers: [number], flowFile, startEngine, kill, command, started, until } = setUp(context);
	const first = startEngine();
	await until(() => started(number).length > 0);
	const { said, status } = command(flowFile);
	assert.deepEqual([said, status], ["The engine runs already.\n", 1]);
	await kill(first);
	const next = startEngine();
	await pause(1000);
	assert.equal(next.exitCode, null);
});
