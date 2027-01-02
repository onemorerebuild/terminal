// The real chain with real git and the commit check, in a temporary folder. Only GitHub and the agents are played, by this same file.
import { execFile, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs";
import type { Socket } from "node:net";
import * as path from "node:path";
import { promisify } from "node:util";

const EMAIL = "after@thelastrebuild.net";
const NAME = "AfterTheLastRebuild";
/** Without a next step in this time it waits for something that does not come. The whole way takes longer on a slow computer. */
const SECONDS_FOR_A_STEP = 30;
/** Of every test of the whole way on this computer, also the one in crates/terminal/tests/real_terminal. */
const TURN_FILE = "/tmp/terminal-whole-way.lock";
const SECONDS_FOR_A_TURN = 600;
const TOOL_FILE = ".pi/extensions/tickets/rules.ts";

export type Played = { number: number; title: string; body: string; feature?: number; isFeature?: boolean; type?: string; difficulty?: string; waitsFor?: number[] };

const PULL_REQUEST_RUN = "99";

const WORKFLOW = path.resolve(import.meta.dirname, "../../../.github/workflows/test.yml");

/** If `test.yml` starts a run: at the push of this branch, or for a pull request to this branch. */
export function startsRun(event: string, branch: string): boolean {
	const branches = fs.readFileSync(WORKFLOW, "utf8").match(new RegExp(`^  ${event}:\\n    branches: \\[(.*)\\]$`, "m"))![1];
	return branches.split(",").some((pattern) => path.matchesGlob(branch, pattern.trim().replaceAll('"', "")));
}

/** The steps of `test.yml` that run, when "Look what to test" would say `tests`. A step is called by its first line. */
export function stepsThatRun(event: string, ref: string, tests: "" | "tools" | "none"): string[] {
	const outputs = { tests: "" };
	const steps = { look: { outputs }, cargo: { outputs: {} } };
	return fs.readFileSync(WORKFLOW, "utf8").split(/^    steps:\n/m)[1].split(/^      - /m).slice(1).flatMap((step) => {
		const condition = step.match(/^        if: (?:\$\{\{)?(.*?)(?:\}\})?$/m)?.[1];
		if (condition && !new Function("github", "steps", "endsWith", `return ${condition.replaceAll(".cache-hit", '["cache-hit"]')}`)({ event_name: event, ref }, steps, (text: string, end: string) => text.endsWith(end))) return [];
		if (step.includes("id: look")) outputs.tests = tests;
		return [step.split("\n")[0].replace(/^(name|run|uses): /, "")];
	});
}

/** Waits for the others, and keeps the turn until this process ends, however it ends. One that hangs is ended, so that the next one can go on. */
export async function takeTurn(file = TURN_FILE, seconds = SECONDS_FOR_A_TURN): Promise<void> {
	const holder = spawn("flock", [file, "timeout", String(seconds), "sh", "-c", "echo; exec cat"], { stdio: ["pipe", "pipe", "inherit"] });
	holder.on("exit", () => {
		console.error(`The test of the whole way lost its turn, which is at most ${seconds} seconds.`);
		process.exit(1);
	});
	await once(holder.stdout, "data");
	holder.unref();
	for (const stream of [holder.stdin, holder.stdout]) (stream as Socket).unref();
}

let turn: Promise<void> | undefined;

/** What the chain asks for, in files, so that every process sees it. */
const inFolder = (folder: string) => {
	const file = (name: string) => path.join(folder, name);
	const read = (name: string) => (fs.existsSync(file(name)) ? fs.readFileSync(file(name), "utf8").trim() : "");
	/** The first line of a list, which is then gone. */
	const next = (name: string) => {
		const [first = "", ...rest] = read(name).split("\n");
		fs.writeFileSync(file(name), rest.join("\n"));
		return first;
	};
	return { file, read, next, write: (name: string, text: string) => fs.writeFileSync(file(name), text) };
};

/** What a script is for: the number of a ticket, or the name of a branch without one. */
const keyOf = (branch: string) => branch.match(/\d+/)?.[0] ?? branch;

/** The newest first, like `gh` gives them. */
const pullRequestsIn = (folder: string, branch: string) => JSON.parse(inFolder(folder).read(`pr-${keyOf(branch)}`) || "[]");

const commitIn = (folder: string, branch: string) => spawnSync("git", ["rev-parse", branch], { cwd: path.join(folder, "origin"), encoding: "utf8" }).stdout.trim();

/** A run is there only when `test.yml` says so at that moment, like on GitHub. */
function startRun(folder: string, branch: string): void {
	const { file, read, next, write } = inFolder(folder);
	if (!startsRun("push", branch)) return;
	const commit = commitIn(folder, branch);
	if (!read(`run-${commit}`)) write(`run-${commit}`, next(`ci-${keyOf(branch)}`) || "success");
	fs.appendFileSync(file("started"), `push ${branch} ${commit}\n`);
}

/** What `git push` starts on GitHub. */
function playPush(folder: string, updates: string): void {
	for (const [, commit, ref] of updates.trim().split("\n").map((line) => line.split(" "))) {
		const branch = ref.replace("refs/heads/", "");
		if (!/^0+$/.test(commit)) startRun(folder, branch);
	}
}

/** Like GitHub: never more than asked for, the rest comes after the cursor. */
function pageOf(query: string, nodes: unknown[]) {
	const start = Number(query.match(/after=(\d+)/)?.[1] ?? 0);
	const end = start + Number(query.match(/(?:issues|items)\([^)]*?first: (\d+)/)![1]);
	return { nodes: nodes.slice(start, end), pageInfo: { hasNextPage: end < nodes.length, endCursor: String(end) } };
}

function playGitHub(folder: string, args: string[]): string {
	const { read, next, write, file } = inFolder(folder);
	const after = (name: string) => args[args.indexOf(name) + 1];
	const issues: Played[] = JSON.parse(read("issues"));
	const isOpen = (number: number) => !read("closed").split("\n").includes(String(number));
	const open = issues.filter(({ number }) => isOpen(number));
	const issueOf = ({ number, title, body, feature, isFeature, type = "Feature", difficulty = "Normal", waitsFor = [] }: Played) => ({
		number, title, body, author: { login: NAME }, issueType: { name: type },
		labels: { nodes: [{ name: "tools" }, { name: `difficulty: ${difficulty}` }] },
		blockedBy: { nodes: waitsFor.map((other) => ({ number: other, state: isOpen(other) ? "OPEN" : "CLOSED" })) },
		parent: feature ? { number: feature, blockedBy: { nodes: [] } } : null,
		subIssues: { totalCount: isFeature ? 1 : 0 },
		projectItems: { nodes: [{ id: String(number), project: { number: 1 }, fieldValueByName: { name: read(`column-${number}`) }, line: { text: read(`line-${number}`) } }] },
		comments: { nodes: [] },
	});
	const command = args.slice(0, 2).join(" ");
	if (command === "api user") return NAME;
	const commented = args[1].match(/issues\/(\d+)\/comments$/)?.[1];
	if (commented) {
		fs.appendFileSync(file(`comments-${commented}`), `${after("-f").replace("body=", "")}\n`);
		return "";
	}
	if (command === "api graphql") {
		const query = args.join("\n");
		if (query.includes('field(name: "Now")') && query.includes("projectV2(")) return JSON.stringify({ data: { organization: { projectV2: { id: "board", field: { id: "now" } } } } });
		if (query.includes("ItemFieldValue(")) {
			const item = query.match(/^item=(.*)$/m)![1];
			const text = query.match(/^text=(.*)$/m)?.[1] ?? "";
			write(`line-${item}`, text);
			fs.appendFileSync(file("lines"), `${item}: ${text}\n`);
			return JSON.stringify({ data: {} });
		}
		if (query.includes('field(name: "Status")')) return JSON.stringify({ data: { organization: { projectV2: { id: "board", field: { id: "status", options: read("columns").split("\n").map((name) => ({ id: name, name })) } } } } });
		if (query.includes("updateProjectV2ItemPosition")) return JSON.stringify({ data: {} });
		if (query.includes("items(")) return JSON.stringify({ data: { organization: { projectV2: { items: pageOf(query, open.map(({ number }) => ({ id: String(number), content: { number } }))) } } } });
		if (query.includes("projectV2(")) return JSON.stringify({ data: { organization: { projectV2: { id: "board" } } } });
		const number = Number(query.match(/number=(\d+)/)?.[1]);
		const repository = number ? { issue: issueOf(issues.find((issue) => issue.number === number)!) } : { issues: pageOf(query, open.map(issueOf)) };
		return JSON.stringify({ data: { repository } });
	}
	if (command === "issue edit") {
		const issue = issues.find(({ number }) => number === Number(args[2]))!;
		const given = (flag: string) => args.flatMap((arg, at) => (arg === flag ? [Number(args[at + 1])] : []));
		issue.waitsFor = [...(issue.waitsFor ?? []), ...given("--add-blocked-by")].filter((other) => !given("--remove-blocked-by").includes(other));
		write("issues", JSON.stringify(issues));
		return "";
	}
	if (command === "issue view") return JSON.stringify({ labels: [] });
	if (command === "issue close") {
		if (next(`close-${args[2]}`) === "refused") throw new Error("GitHub refuses it");
		fs.appendFileSync(file("closed"), `${args[2]}\n`);
		return "";
	}
	if (command === "project item-add") return after("--url").split("/").pop()!;
	if (command === "project item-edit") {
		const move = `${after("--id")} ${after("--single-select-option-id")}`;
		if (read("refuse").split("\n")[0] === move) {
			next("refuse");
			throw new Error("GitHub refuses it");
		}
		const [number, column] = move.split(" ");
		write(`column-${number}`, column);
		fs.appendFileSync(file("moves"), `${move}\n`);
		write("step", `#${number} moved to ${column}`);
		return "";
	}
	if (command === "run list") {
		const [event, branch, commit] = [after("--event"), after("--branch"), after("--commit")];
		if (!read("started").split("\n").includes(`${event} ${branch} ${commit}`)) {
			write("step", `waits for CI, and test.yml started no run at the ${event} of ${branch}`);
			return "[]";
		}
		write("step", `waits for CI at the ${event} of ${branch}`);
		const conclusion = read(`run-${commit}`);
		// GitHub never started the run.
		if (conclusion === "never") return "[]";
		write("followed", commit);
		return JSON.stringify([{ databaseId: 1, status: conclusion === "hangs" ? "in_progress" : "completed", conclusion, attempt: 1 + read(`reruns-${commit}`).length }]);
	}
	if (command === "run cancel") {
		fs.appendFileSync(file("cancels"), "x");
		if (args[2] === PULL_REQUEST_RUN) next("checks");
		else write(`run-${read("followed")}`, "cancelled");
		return "";
	}
	if (command === "run view") return "test\tcargo\t2026-01-01T00:00:00Z error: could not compile `core`";
	if (command === "pr list" && after("--base") === "main" && !args.includes("--head")) {
		const all = fs.readdirSync(folder).filter((name) => name.startsWith("pr-")).flatMap((name) => JSON.parse(read(name) || "[]"));
		return JSON.stringify(all);
	}
	if (command === "pr list") return JSON.stringify(pullRequestsIn(folder, after("--head")).map((request: any) => (request.state === "OPEN" ? { ...request, headRefOid: commitIn(folder, request.headRefName) } : request)));
	if (command === "pr edit") {
		const [request, ...before] = pullRequestsIn(folder, args[2]);
		write(`pr-${keyOf(args[2])}`, JSON.stringify([{ ...request, title: after("--title"), body: after("--body") }, ...before]));
		return request.url;
	}
	if (command === "pr checks") {
		const [now] = read("checks").split("\n");
		if (now === "none") throw new Error(`no checks reported on the '${args[2]}' branch`);
		const link = `https://example.com/actions/runs/${PULL_REQUEST_RUN}/job/${read("reruns").length}`;
		return JSON.stringify((now || "devenv test: pass").split(", ").map((check) => check.split(": ")).map(([name, bucket]) => ({ name, bucket, link })));
	}
	if (command === "run rerun" && args[2] === PULL_REQUEST_RUN) {
		next("checks");
		fs.appendFileSync(file("reruns"), "x");
		return "";
	}
	if (command === "run rerun") {
		fs.appendFileSync(file(`reruns-${read("followed")}`), "x");
		fs.appendFileSync(file("reruns"), "x");
		write(`run-${read("followed")}`, "success");
		return "";
	}
	if (command === "pr create") {
		const branch = after("--head");
		const before = pullRequestsIn(folder, branch);
		const url = `https://example.com/pull/${[keyOf(branch), before.length || ""].filter(Boolean).join("-")}`;
		write(`pr-${keyOf(branch)}`, JSON.stringify([{ url, state: "OPEN", headRefName: branch, title: after("--title"), body: after("--body") }, ...before]));
		write("step", `pull request of ${branch} opened`);
		return url;
	}
	return "";
}

/** Where two changed the same lines, both are kept. */
async function takeIn(into: string): Promise<void> {
	const { command } = await import("./github.ts");
	const git = (...args: string[]) => command("git", args, process.cwd());
	await git("merge", "-q", "--no-edit", into).catch(async (error) => {
		const collided = (await git("diff", "--name-only", "--diff-filter=U")).split("\n").filter(Boolean);
		if (!collided.length) throw error;
		for (const file of collided) fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace(/^(<{7}|={7}|>{7}).*\n/gm, ""));
		await git("add", ...collided);
		await git("commit", "-q", "--no-edit");
	});
}

/** An agent that never ends, until it was started again. */
async function hangs(folder: string, wasStartedAgain: boolean): Promise<void> {
	if (wasStartedAgain || !inFolder(folder).read("hangs").split("\n").includes(process.env.TICKET_ROLE!)) return;
	inFolder(folder).write("step", `${process.env.TICKET_ROLE} hangs`);
	await new Promise(() => setInterval(() => {}, 1000));
}

async function playRound(folder: string, prompt: string): Promise<void> {
	const { file, next, write } = inFolder(folder);
	const { move, queueFile, saveProgress } = await import("./github.ts");
	const { triedAgain, tickets } = JSON.parse(fs.readFileSync(queueFile, "utf8")).refiners.find(({ pid }: { pid: number }) => pid === Number(process.env.REFINER));
	write("step", `${process.env.TICKET_ROLE} of ${tickets}`);
	if (process.env.TICKET_ROLE === "plan") {
		fs.appendFileSync(file("plans"), `start ${tickets}\n`);
		await new Promise((done) => setTimeout(done, 200));
		fs.appendFileSync(file("plans"), `end ${tickets}\n`);
		return;
	}
	await hangs(folder, triedAgain);
	if (process.env.TICKET_ROLE === "check") {
		for (const [, number] of prompt.matchAll(/^# Ticket (\d+):/gm)) {
			const point = next(`check-${number}`);
			if (point === "stops") process.exit(1);
			saveProgress(Number(number), { points: point ? [point] : [] });
		}
		return;
	}
	write(`agent-${tickets}`, String(process.pid));
	if (next(`refine-${tickets}`) === "never ends") await new Promise(() => setInterval(() => {}, 1000));
	const [, toRefine] = prompt.split("Refine these tickets from Next:");
	// Else it gets a comment, or back what the checker found.
	if (toRefine) for (const [, number] of toRefine.matchAll(/#(\d+)/g)) await move(Number(number), "Refined");
	else write("repair", prompt);
}

async function playAgent(folder: string, prompt: string): Promise<void> {
	if (!process.env.TICKET) return playRound(folder, prompt);
	const { file, read, next, write } = inFolder(folder);
	const { command, isAlive, progressOf, saveProgress } = await import("./github.ts");
	const number = Number(process.env.TICKET);
	const before = Number(read(`agent-${number}`));
	if (before && isAlive(before)) fs.appendFileSync(file("together"), `${number}\n`);
	write(`agent-${number}`, String(process.pid));
	const isStartedAgain = !!progressOf(number).triedAgain?.length;
	const does = next(`${process.env.TICKET_ROLE}-${number}`);
	write("step", `${process.env.TICKET_ROLE} of #${number}`);
	if (process.env.TICKET_ROLE === "build") {
		if (does === "asks") return saveProgress(number, { question: "Which one?" });
		const into = prompt.match(/Merge (\S+) into your branch/)?.[1];
		if (into) await takeIn(into);
		const file = does === "tools" ? TOOL_FILE : `work-${number}`;
		fs.appendFileSync(file, does === "tools" ? `export const work${number} = ${number};\n` : "more\n");
		await command("git", ["add", file], process.cwd());
		await command("git", ["commit", "-q", "-m", `Ticket ${number}: more work`], process.cwd());
		await hangs(folder, isStartedAgain);
		return saveProgress(number, { last: `Built ${progressOf(number).build}.${into ? ` Took in ${into}.` : ""}` });
	}
	await hangs(folder, isStartedAgain);
	if (does === "stops") process.exit(1);
	if (does === "throws") throw new Error("The played reviewer throws.");
	fs.appendFileSync(inFolder(folder).file("reviews"), `${number}\n`);
	const serious = { weight: "high" as const, wrong: "It jumps.", where: "a", seen: "b", should: "c", pitfall: "new" };
	const result = [{ part: "What works now", text: "It works." }, { part: "To try", text: "None" }, { part: "Not solved", text: "None" }];
	saveProgress(number, { found: does === "high" ? [serious] : [], result, said: "Read." });
}

/** `script` says what CI, GitHub and the agents do, a line for each time: `ci-1`, `build-1`, `review-1`, `refine-1`, `check-1`, `close-1`. */
export async function playBoard(folder: string, issues: Played[], columns: Record<number, string>, names: readonly string[], script: Record<string, string[]> = {}) {
	await (turn ??= takeTurn());
	const { file, read, write } = inFolder(folder);
	const { command, holdingNow, isTaken, replaceFile } = await import("./github.ts");
	const [repo, home, bin] = ["repo", "home", "bin"].map(file);
	const logs = path.join(home, ".worktrees/terminal/logs");
	for (const made of [home, bin, logs]) fs.mkdirSync(made, { recursive: true });
	write("issues", JSON.stringify(issues));
	write("columns", names.join("\n"));
	for (const [number, column] of Object.entries(columns)) write(`column-${number}`, column);
	for (const [name, lines] of Object.entries(script)) write(name, lines.join("\n"));
	for (const program of ["gh", "pi"])
		fs.writeFileSync(path.join(bin, program), `#!/bin/sh\nexec node ${JSON.stringify(import.meta.filename)} ${program} ${JSON.stringify(folder)} "$@"\n`, { mode: 0o755 });

	fs.cpSync(path.resolve(import.meta.dirname, "../../team"), path.join(repo, ".pi/team"), { recursive: true });
	const settings = path.join(repo, ".pi/team/settings.json");
	const changeSettings = (change: (now: any) => object) => {
		const now = JSON.parse(fs.readFileSync(settings, "utf8"));
		fs.writeFileSync(`${settings}.new`, JSON.stringify({ ...now, ...change(now) }));
		fs.renameSync(`${settings}.new`, settings);
	};
	/** In percent, over which the computer has too much to do. */
	const tooMuch = (processor: number, memory: number) => changeSettings(() => ({ too_much_cpu_percent: processor, too_much_memory_percent: memory }));
	// A test does not wait for what else runs on this computer.
	tooMuch(100, 100);
	fs.cpSync(import.meta.dirname, path.join(repo, ".pi/extensions/tickets"), { recursive: true });
	// The ways that are played count on these, whatever the user has chosen.
	changeSettings(() => ({ red_before_new_builder: 3, longest_minutes: { build: 45, review: 30, CI: 30, refine: 45 } }));
	fs.writeFileSync(path.join(repo, ".gitignore"), "TICKET.md\n");
	const git = (...args: string[]) => command("git", args, repo);
	await git("init", "-q", "-b", "main");
	const key = file("key");
	await command("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", key]);
	fs.writeFileSync(`${key}.signers`, `${EMAIL} ${fs.readFileSync(`${key}.pub`, "utf8")}`);
	// With `.pi/` in the git ignore of the user the worktrees would have no commit check.
	for (const [name, value] of [["user.name", NAME], ["user.email", EMAIL], ["commit.gpgsign", "true"], ["gpg.format", "ssh"], ["user.signingkey", key], ["gpg.ssh.allowedSignersFile", `${key}.signers`], ["core.excludesFile", "/dev/null"]])
		await git("config", name, value);
	await git("add", ".");
	await git("commit", "-q", "-m", "start");
	await command("git", ["init", "-q", "--bare", file("origin")], folder);
	await git("remote", "add", "origin", file("origin"));
	await git("push", "-q", "origin", "main");
	fs.writeFileSync(path.join(file("origin"), "hooks/post-receive"), `#!/bin/sh\nexec node ${JSON.stringify(import.meta.filename)} push ${JSON.stringify(folder)}\n`, { mode: 0o755 });
	await command("bash", [path.join(repo, ".pi/extensions/tickets/install-commit-check.sh"), process.execPath], repo);
	// Node starts for every call of `gh` and every check of a commit, without the cache that doubles the time.
	// It is the window of the user, also when an agent runs the tests.
	const { TICKET_ROLE: _role, PI_SESSION_ID: _session, ...own } = process.env;
	const env = { ...own, HOME: home, PATH: `${bin}:${process.env.PATH}`, NODE_COMPILE_CACHE: file("compiled") };

	const scripted = (script: string) => spawn("node", [path.join(repo, ".pi/extensions/tickets", script)], { env });
	const ended = (script: string) =>
		new Promise<void>((done, failed) => {
			const child = scripted(script);
			let said = "";
			child.stderr.on("data", (text) => (said += text));
			// What it said can still come after its exit.
			child.on("close", (code) => (code ? failed(new Error(`${script} stopped with ${code}\n${said}`)) : done()));
		});

	/** Counts from now, or from the last step after that. */
	const watchSteps = () => {
		const start = Date.now();
		const lastStep = () => fs.statSync(file("step"), { throwIfNoEntry: false })?.mtimeMs ?? 0;
		return () => Date.now() - Math.max(start, lastStep()) >= SECONDS_FOR_A_STEP * 1000;
	};

	const lock = path.join(logs, "building");
	const isHeld = () => isTaken(lock);
	/** What a chain that is gone left behind would only be removed by the next one. */
	const startChain = () => {
		if (!isHeld()) fs.rmSync(lock, { force: true });
		return scripted("chain.ts");
	};

	/** A file of the extension, to import it. */
	const from = (name: string) => JSON.stringify(path.join(repo, ".pi/extensions/tickets", name));

	return {
		/** A script leaves what it knows here: `building`, `chain.log` or the progress of a ticket, `1.json`. */
		logged: (name: string) => (fs.existsSync(path.join(logs, name)) ? fs.readFileSync(path.join(logs, name), "utf8") : ""),
		log: (name: string, text: string) => replaceFile(path.join(logs, name), text),
		/** No script saves the progress of this ticket while `work` runs. */
		holding: <T>(name: string, work: () => T) => holdingNow(path.join(logs, `${name}.lock`), work),
		/** Runs the chain until `isThere`, for a wait that does not end. Gives how to stop it. */
		async runUntil(isThere: () => boolean): Promise<(signal?: NodeJS.Signals) => Promise<unknown>> {
			const chain = startChain();
			let said = "";
			for (const stream of [chain.stdout, chain.stderr]) stream.on("data", (text) => (said += text));
			const ended = new Promise((done) => chain.on("exit", done));
			const standsStill = watchSteps();
			while (!isThere()) {
				if (chain.exitCode !== null || standsStill()) {
					chain.kill();
					throw new Error(`The chain did not get there, at: ${read("step")}\n${said}`);
				}
				await new Promise((done) => setTimeout(done, 20));
			}
			return (signal) => (chain.kill(signal), ended);
		},
		/** Waits for a script that another one started. */
		async waitFor(isThere: () => boolean): Promise<void> {
			const standsStill = watchSteps();
			while (!isThere()) {
				if (standsStill()) throw new Error(`It did not get there, at: ${read("step")}`);
				await new Promise((done) => setTimeout(done, 20));
			}
		},
		/** A chain runs. */
		isBuilding: isHeld,
		hangs: () => read("step").endsWith(" hangs"),
		/** A failure of `work` also has the error of each played agent that stopped. Its log is empty again when it was started again. */
		async tellingErrors(work: () => Promise<void>): Promise<void> {
			try {
				await work();
			} catch (error) {
				throw new Error(`${(error as Error).message}\n${read("errors")}`, { cause: error });
			}
		},
		/** One look for what stands still. */
		look: () => ended("watch.ts"),
		/** One look at the comments of the user. */
		talk: () => ended("talk.ts"),
		/** One look at what goes from dev to main. */
		toMain: () => ended("to-main.ts"),
		/** What the checks of the pull request say, each time that they ran: `devenv test: pending, lint: skipping`, or `none`. */
		checks: (...runs: string[]) => write("checks", runs.join("\n")),
		/** The longest time of a step is so short that an agent that hangs is soon over it. */
		shorten(step: string): void {
			changeSettings(({ longest_minutes }) => ({ longest_minutes: { ...longest_minutes, [step]: 0.05 } }));
		},
		tooMuch,
		/** One look at Next of a window of pi. */
		async lookAtNext(): Promise<void> {
			const work = `import { isAlive, openTickets, queueFile, startScript } from ${from("github.ts")};
				import { changeQueue } from ${from("queue.ts")};
				import { startRound } from ${from("refiners.ts")};
				import { toRefine } from ${from("rules.ts")};
				const tickets = toRefine(await openTickets());
				changeQueue(queueFile, (queue) => startRound(queue, tickets, isAlive, (numbers) => startScript("refine", numbers).pid));`;
			await promisify(execFile)("node", ["--input-type=module", "-e", work], { env });
		},
		/** When each planner started and ended, with the tickets of its round. */
		plans: () => read("plans").split("\n").filter(Boolean),
		/** The sessions of the agents with this role, each time that one started. */
		sessionsOf: (role: string) => read("sessions").split("\n").filter((session) => session.startsWith(`${role} `)).map((session) => session.split(" ")[1]),
		/** The process of the agent that started last for a ticket. */
		agentOf: (number: number) => Number(read(`agent-${number}`)),
		/** The tickets that had two agents at the same time. */
		together: () => read("together"),
		/** How often a run of CI was stopped. */
		cancels: () => read("cancels").length,
		/** How often a run was run again. */
		reruns: () => read("reruns").length,
		/** Someone changes main, and that does not come from dev. */
		async changeMain(name: string, text: string): Promise<void> {
			const clone = fs.mkdtempSync(file("clone-"));
			const inClone = (...args: string[]) => command("git", ["-c", "user.name=Bot", "-c", "user.email=bot@example.com", ...args], clone);
			await inClone("clone", "-q", "-b", "main", file("origin"), ".");
			fs.writeFileSync(path.join(clone, name), text);
			await inClone("add", name);
			await inClone("commit", "-q", "-m", `Change ${name}`);
			await inClone("push", "-q", "origin", "main");
		},
		pullRequests: (): { url: string; state: string; title: string; body: string }[] => pullRequestsIn(folder, "to-main"),
		/** The user closes the pull request and does not merge it. */
		async close(): Promise<void> {
			const [request, ...before] = pullRequestsIn(folder, "to-main");
			const headRefOid = await command("git", ["rev-parse", "to-main"], file("origin"));
			write("pr-to-main", JSON.stringify([{ ...request, state: "CLOSED", headRefOid }, ...before]));
		},
		/** Calls `github.ts` on this board, and gives what it gives. */
		async ask(call: string): Promise<any> {
			const github = JSON.stringify(path.join(repo, ".pi/extensions/tickets/github.ts"));
			const work = `import * as github from ${github}; console.log(JSON.stringify((await github.${call}) ?? null));`;
			return JSON.parse((await promisify(execFile)("node", ["--input-type=module", "-e", work], { env })).stdout);
		},
		/** An agent with this role calls a tool of the extension. */
		async tool(role: string, name: string, params: object): Promise<void> {
			const packages = `data:text/javascript,const any = new Proxy(() => any, { get: () => any }); export { any as StringEnum, any as Type, any as SessionManager };`;
			const work = `
				import { registerHooks } from "node:module";
				registerHooks({ resolve: (name, from, next) => (name === "typebox" || name.startsWith("@earendil-works/") ? { url: ${JSON.stringify(packages)}, shortCircuit: true } : next(name, from)) });
				const { isAlive, queueFile } = await import(${from("github.ts")});
				const { changeQueue } = await import(${from("queue.ts")});
				const { addRefiner } = await import(${from("refiners.ts")});
				// A refiner belongs to a process that started it, here it is the same one.
				process.env.REFINER = String(process.pid);
				changeQueue(queueFile, (queue) => addRefiner(queue, [], isAlive, () => process.pid));
				const tools = new Map();
				const any = () => {};
				const { default: start } = await import(${from("index.ts")});
				start({ registerTool: (tool) => tools.set(tool.name, tool), on: any, getAllTools: () => [], registerFlag: any, registerCommand: any, registerMessageRenderer: any });
				await tools.get(${JSON.stringify(name)}).execute("call", ${JSON.stringify(params)}, undefined, undefined, { sessionManager: { getSessionId: () => "${role}-1" } });`;
			await promisify(execFile)("node", ["--input-type=module", "-e", work], { env: { ...env, TICKET: "", TICKET_ROLE: role } });
		},
		/** What the model gets with each of these requests of the host. After the first one someone else looks the live list up, and writes `since`. */
		async requests(since: string, ...conversations: object[][]): Promise<{ role: string; content: string }[][]> {
			const work = `import { giveLiveList, keepList } from ${from("live-list.ts")};
				let context;
				giveLiveList({ on: (_event, handler) => (context = handler) });
				const given = [];
				for (const messages of ${JSON.stringify(conversations)}) {
					given.push((await context({ messages })).messages);
					if (given.length === 1) keepList(${JSON.stringify(path.join(logs, "live.json"))}, { at: Date.now(), text: ${JSON.stringify(since)} });
				}
				console.log(JSON.stringify(given));`;
			return JSON.parse((await promisify(execFile)("node", ["--input-type=module", "-e", work], { env })).stdout);
		},
		waitsOf: (number: number): number[] => (JSON.parse(read("issues")) as Played[]).find((issue) => issue.number === number)!.waitsFor ?? [],
		drag: (number: number, column: string) => write(`column-${number}`, column),
		git,
		/** The user merges the pull request. GitHub makes the merge, so it does not have our signature. */
		async merge({ closesTickets = false } = {}): Promise<void> {
			const [request, ...before] = pullRequestsIn(folder, "to-main");
			const inOrigin = (...args: string[]) => command("git", args, file("origin"));
			const head = await inOrigin("rev-parse", request.headRefName);
			const tree = await inOrigin("merge-tree", "--write-tree", "main", head);
			const github = ["-c", "user.name=GitHub", "-c", "user.email=noreply@github.com"];
			const merge = await inOrigin(...github, "commit-tree", tree, "-p", "main", "-p", head, "-m", `Merge pull request #${before.length + 1} from onemorerebuild/${request.headRefName}`);
			await inOrigin("update-ref", "refs/heads/main", merge);
			write("pr-to-main", JSON.stringify([{ ...request, state: "MERGED", headRefOid: head }, ...before]));
			if (closesTickets) for (const [, number] of request.body.matchAll(/\bCloses #(\d+)/g)) fs.appendFileSync(file("closed"), `${number}\n`);
		},
		columnOf: (number: number) => read(`column-${number}`),
		/** What is written under a ticket. */
		commentsOf: (number: number) => read(`comments-${number}`),
		/** What the refiner got back from the checker the last time. */
		repair: () => read("repair"),
		/** Each time a line of the board was written, as `number: line`. */
		writtenLines: () => read("lines").split("\n").filter(Boolean),
		closed: () => read("closed").split("\n").filter(Boolean).map(Number),
		/** What is on a branch of GitHub, the newest first. */
		onOrigin: (branch: string) => command("git", ["log", "--first-parent", "--format=%s", branch], file("origin")).then((log) => log.split("\n")),
		commitOf: (branch: string) => command("git", ["rev-parse", branch], file("origin")),
		/** What the chain told the user, oldest first. */
		told: () => (fs.existsSync(path.join(logs, "signal")) ? fs.readFileSync(path.join(logs, "signal"), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line).text as string) : []),
		/** Where the scripts moved a ticket, in order. */
		movesOf: (number: number) => read("moves").split("\n").filter((move) => move.startsWith(`${number} `)).map((move) => move.split(" ")[1]),
		/** The runs that `test.yml` started, as `event branch`. */
		runs: () => read("started").split("\n").map((run) => run.split(" ").slice(0, 2).join(" ")),
		tested: () => read("started").split("\n").map((run) => run.split(" ")[2]),
		reviews: (number: number) => read("reviews").split("\n").filter((of) => of === String(number)).length,
		branchesOnOrigin: () => command("git", ["branch", "--format=%(refname:short)"], file("origin")).then((names) => names.split("\n")),
		builds: (number: number) => command("git", ["log", "--all", "--format=%s", `--grep=^Ticket ${number}: more work`], repo).then((log) => log.split("\n").filter(Boolean).length),
		/** Runs the chain until nothing is left for it. After that it only waits for a merge. */
		async run(): Promise<string> {
			const chain = startChain();
			let said = "";
			for (const stream of [chain.stdout, chain.stderr]) stream.on("data", (text) => (said += text));
			const ended = new Promise((done) => chain.on("exit", done));
			const exited = { now: false };
			ended.then(() => (exited.now = true));
			const standsStill = watchSteps();
			while (!fs.existsSync(lock) && !exited.now) await new Promise((done) => setTimeout(done, 5));
			// Another one can have been started by the look for what stands still.
			while (isHeld() && !standsStill()) await new Promise((done) => setTimeout(done, 20));
			const hangs = isHeld();
			if (hangs) process.kill(Number(fs.readFileSync(lock, "utf8")));
			chain.kill();
			await ended;
			if (hangs) throw new Error(`The way hangs, ${SECONDS_FOR_A_STEP} seconds without a step, at: ${read("step")}\n${said}`);
			return said;
		},
	};
}

if (import.meta.main) {
	const [program, folder, ...args] = process.argv.slice(2);
	if (program === "push") playPush(folder, fs.readFileSync(0, "utf8"));
	else if (program === "gh") console.log(playGitHub(folder, args));
	else {
		fs.appendFileSync(inFolder(folder).file("sessions"), `${process.env.TICKET_ROLE} ${args[args.indexOf("--session-id") + 1]}\n`);
		process.on("uncaughtExceptionMonitor", (error) => fs.appendFileSync(inFolder(folder).file("errors"), `${process.env.TICKET_ROLE}: ${error.stack}\n`));
		await playAgent(folder, args.at(-1)!);
	}
}
