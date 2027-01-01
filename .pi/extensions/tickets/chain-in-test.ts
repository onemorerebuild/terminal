// The real chain with real git and the commit check, in a temporary folder. Only GitHub and the agents are played, by this same file.
import { execFile, spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { promisify } from "node:util";

const EMAIL = "after@thelastrebuild.net";
const NAME = "AfterTheLastRebuild";
/** A way that takes longer waits for something that does not come. */
const SECONDS_FOR_A_WAY = 30;
const TOOL_FILE = ".pi/extensions/tickets/rules.ts";

export type Played = { number: number; title: string; body: string; feature?: number; isFeature?: boolean; type?: string; waitsFor?: number[] };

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

const pullRequestIn = (folder: string, branch: string) => JSON.parse(inFolder(folder).read(`pr-${branch.match(/\d+/)![0]}`) || "[]")[0];

const canBeMerged = (folder: string, branch: string) => spawnSync("git", ["merge-tree", "--write-tree", "main", branch], { cwd: inFolder(folder).file("origin") }).status === 0;

/** A run is there only when `test.yml` says so at that moment, like on GitHub. */
function startRun(folder: string, event: "push" | "pull_request", branch: string): void {
	const { file, read, next, write } = inFolder(folder);
	// A pull request is to main, a push is of the branch itself.
	if (!startsRun(event, event === "push" ? branch : "main")) return;
	const commit = spawnSync("git", ["rev-parse", branch], { cwd: file("origin"), encoding: "utf8" }).stdout.trim();
	if (!read(`run-${commit}`)) write(`run-${commit}`, next(`ci-${branch.match(/\d+/)![0]}`) || "success");
	fs.appendFileSync(file("started"), `${event} ${branch} ${commit}\n`);
}

/** GitHub starts none for a pull request that collides. */
function startPullRequestRun(folder: string, branch: string): void {
	const request = pullRequestIn(folder, branch);
	if (request?.state === "OPEN" && request.headRefName === branch && canBeMerged(folder, branch)) startRun(folder, "pull_request", branch);
}

/** What `git push` starts on GitHub. */
function playPush(folder: string, updates: string): void {
	for (const [, commit, ref] of updates.trim().split("\n").map((line) => line.split(" "))) {
		const branch = ref.replace("refs/heads/", "");
		if (/^0+$/.test(commit)) continue;
		startRun(folder, "push", branch);
		startPullRequestRun(folder, branch);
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
	const issueOf = ({ number, title, body, feature, isFeature, type = "Feature", waitsFor = [] }: Played) => ({
		number, title, body, author: { login: NAME }, issueType: { name: type },
		labels: { nodes: [{ name: "tools" }, { name: "difficulty: Normal" }] },
		blockedBy: { nodes: waitsFor.map((other) => ({ number: other, state: "OPEN" })) },
		parent: feature ? { number: feature, title: issues.find((issue) => issue.number === feature)!.title, blockedBy: { nodes: [] } } : null,
		subIssues: { totalCount: isFeature ? 1 : 0 },
		projectItems: { nodes: [{ project: { number: 1 }, fieldValueByName: { name: read(`column-${number}`) } }] },
		comments: { nodes: [] },
	});
	const command = args.slice(0, 2).join(" ");
	if (command === "api user") return NAME;
	if (command === "api graphql") {
		const query = args.join("\n");
		if (query.includes("field(name:")) return JSON.stringify({ data: { organization: { projectV2: { id: "board", field: { id: "status", options: read("columns").split("\n").map((name) => ({ id: name, name })) } } } } });
		if (query.includes("updateProjectV2ItemPosition")) return JSON.stringify({ data: {} });
		if (query.includes("items(")) return JSON.stringify({ data: { organization: { projectV2: { items: pageOf(query, issues.map(({ number }) => ({ id: String(number), content: { number } }))) } } } });
		if (query.includes("projectV2(")) return JSON.stringify({ data: { organization: { projectV2: { id: "board" } } } });
		const number = Number(query.match(/number=(\d+)/)?.[1]);
		const repository = number ? { issue: issueOf(issues.find((issue) => issue.number === number)!) } : { issues: pageOf(query, issues.map(issueOf)) };
		return JSON.stringify({ data: { repository } });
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
		fs.appendFileSync(file("runs"), `${event} ${branch}\n`);
		// A test that never ends.
		if (read(`run-${commit}`) === "never") return "[]";
		return JSON.stringify([{ databaseId: 1, status: "completed", conclusion: read(`run-${commit}`), attempt: 1 }]);
	}
	if (command === "run view") return "test\tcargo\t2026-01-01T00:00:00Z error: could not compile `core`";
	if (command === "pr list") return read(`pr-${after("--head").match(/\d+/)![0]}`) || "[]";
	if (command === "pr create") {
		const branch = after("--head");
		const number = branch.match(/\d+/)![0];
		const url = `https://example.com/pull/${number}`;
		write(`pr-${number}`, JSON.stringify([{ url, state: "OPEN", headRefName: branch }]));
		write("step", `pull request of #${number} opened`);
		startPullRequestRun(folder, branch);
		return url;
	}
	if (command === "pr view") {
		const number = args[2].split("/").pop()!;
		const { headRefName } = pullRequestIn(folder, number);
		return JSON.stringify({ mergeable: next(`mergeable-${number}`) || (canBeMerged(folder, headRefName) ? "MERGEABLE" : "CONFLICTING") });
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

async function playAgent(folder: string, prompt: string): Promise<void> {
	const { next, write } = inFolder(folder);
	const { command, progressOf, saveProgress } = await import("./github.ts");
	const number = Number(process.env.TICKET);
	const does = next(`${process.env.TICKET_ROLE}-${number}`);
	write("step", `${process.env.TICKET_ROLE} of #${number}`);
	if (process.env.TICKET_ROLE === "build") {
		if (does === "asks") return saveProgress(number, { question: "Which one?" });
		if (does === "closes") write(`pr-${number}`, JSON.stringify([{ state: "CLOSED" }]));
		const into = prompt.match(/Merge (\S+) into your branch/)?.[1];
		if (into) await takeIn(into);
		const file = does === "tools" ? TOOL_FILE : `work-${number}`;
		if (does === "main moves") {
			// The same file with other words, so that the work of the builder collides with it.
			const git = (...args: string[]) => command("git", args, process.cwd());
			const branch = await git("branch", "--show-current");
			await git("checkout", "-q", "--detach", "origin/main");
			fs.writeFileSync(file, "other\n");
			await git("add", file);
			await git("commit", "-q", "-m", "Ticket 99: moves main");
			await git("push", "-q", "origin", "HEAD:main");
			await git("checkout", "-q", branch);
		}
		fs.appendFileSync(file, does === "tools" ? `export const work${number} = ${number};\n` : "more\n");
		await command("git", ["add", file], process.cwd());
		await command("git", ["commit", "-q", "-m", `Ticket ${number}: more work`], process.cwd());
		return saveProgress(number, { last: `Built ${progressOf(number).build}.` });
	}
	if (does === "stops") process.exit(1);
	const serious = { weight: "high" as const, wrong: "It jumps.", where: "a", seen: "b", should: "c", pitfall: "new" };
	const result = [{ part: "What works now", text: "It works." }, { part: "To try", text: "None" }, { part: "Not solved", text: "None" }];
	saveProgress(number, { found: does === "high" ? [serious] : [], result, said: "Read." });
}

/** `script` says what CI, GitHub and the agents do, a line for each time: `ci-1`, `build-1`, `review-1`, `feature-10`, `mergeable-1`. */
export async function playBoard(folder: string, issues: Played[], columns: Record<number, string>, names: readonly string[], script: Record<string, string[]> = {}) {
	const { file, read, write } = inFolder(folder);
	const { command } = await import("./github.ts");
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
	fs.cpSync(import.meta.dirname, path.join(repo, ".pi/extensions/tickets"), { recursive: true });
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
	const until = Date.now() + SECONDS_FOR_A_WAY * 1000;
	// Node starts for every call of `gh` and every check of a commit, without the cache that doubles the time.
	const env = { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}`, NODE_COMPILE_CACHE: file("compiled") };

	const scripted = (script: string) => spawn("node", [path.join(repo, ".pi/extensions/tickets", script)], { env });

	return {
		/** A script leaves what it knows here: `building`, `chain.log` or the progress of a ticket, `1.json`. */
		logged: (name: string) => (fs.existsSync(path.join(logs, name)) ? fs.readFileSync(path.join(logs, name), "utf8") : ""),
		log: (name: string, text: string) => fs.writeFileSync(path.join(logs, name), text),
		/** Runs the chain until `isThere`, for a wait that does not end. Gives how to stop it. */
		async runUntil(isThere: () => boolean): Promise<() => Promise<unknown>> {
			const chain = scripted("chain.ts");
			let said = "";
			for (const stream of [chain.stdout, chain.stderr]) stream.on("data", (text) => (said += text));
			const ended = new Promise((done) => chain.on("exit", done));
			while (!isThere()) {
				if (chain.exitCode !== null || Date.now() >= until) {
					chain.kill();
					throw new Error(`The chain did not get there, at: ${read("step")}\n${said}`);
				}
				await new Promise((done) => setTimeout(done, 20));
			}
			return () => (chain.kill(), ended);
		},
		/** One look for what stands still. */
		look: () => new Promise((done, failed) => scripted("watch.ts").on("exit", (code) => (code ? failed(new Error(`watch.ts stopped with ${code}`)) : done(code)))),
		/** Calls `github.ts` on this board, and gives what it gives. */
		async ask(call: string): Promise<any> {
			const github = JSON.stringify(path.join(repo, ".pi/extensions/tickets/github.ts"));
			const work = `import * as github from ${github}; console.log(JSON.stringify((await github.${call}) ?? null));`;
			return JSON.parse((await promisify(execFile)("node", ["--input-type=module", "-e", work], { env })).stdout);
		},
		drag: (number: number, column: string) => write(`column-${number}`, column),
		git,
		/** The user merges the pull request. GitHub makes the merge, so it does not have our signature. */
		async merge(number: number): Promise<void> {
			const [request] = JSON.parse(read(`pr-${number}`));
			const inOrigin = (...args: string[]) => command("git", args, file("origin"));
			const head = await inOrigin("rev-parse", request.headRefName);
			const tree = await inOrigin("merge-tree", "--write-tree", "main", head);
			const github = ["-c", "user.name=GitHub", "-c", "user.email=noreply@github.com"];
			const merge = await inOrigin(...github, "commit-tree", tree, "-p", "main", "-p", head, "-m", `Merge pull request #${number} from onemorerebuild/${request.headRefName}`);
			await inOrigin("update-ref", "refs/heads/main", merge);
			write(`pr-${number}`, JSON.stringify([{ ...request, state: "MERGED", headRefOid: head }]));
		},
		columnOf: (number: number) => read(`column-${number}`),
		/** What the chain told the user, oldest first. */
		told: () => (fs.existsSync(path.join(logs, "signal")) ? fs.readFileSync(path.join(logs, "signal"), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line).text as string) : []),
		/** Where the scripts moved a ticket, in order. */
		movesOf: (number: number) => read("moves").split("\n").filter((move) => move.startsWith(`${number} `)).map((move) => move.split(" ")[1]),
		/** What `ticket_deliver` leaves for a feature that stopped. */
		goesOn: (number: number) => {
			const progress = path.join(logs, `${number}.json`);
			fs.writeFileSync(progress, JSON.stringify({ ...JSON.parse(fs.readFileSync(progress, "utf8")), deliver: true, problem: undefined }));
		},
		/** The runs that were waited for, as `event branch`. */
		waitedFor: () => [...new Set(read("runs").split("\n"))],
		branchesOnOrigin: () => command("git", ["branch", "--format=%(refname:short)"], file("origin")).then((names) => names.split("\n")),
		builds: (number: number) => command("git", ["log", "--all", "--format=%s", `--grep=^Ticket ${number}: more work`], repo).then((log) => log.split("\n").filter(Boolean).length),
		/** Runs the chain until nothing is left for it. After that it only waits for a merge. */
		async run(): Promise<string> {
			const chain = scripted("chain.ts");
			let said = "";
			for (const stream of [chain.stdout, chain.stderr]) stream.on("data", (text) => (said += text));
			const ended = new Promise((done) => chain.on("exit", done));
			const lock = path.join(logs, "building");
			const exited = { now: false };
			ended.then(() => (exited.now = true));
			while (!fs.existsSync(lock) && !exited.now) await new Promise((done) => setTimeout(done, 5));
			while (fs.existsSync(lock) && !exited.now && Date.now() < until) await new Promise((done) => setTimeout(done, 20));
			const hangs = fs.existsSync(lock) && !exited.now;
			chain.kill();
			await ended;
			if (hangs) throw new Error(`The way hangs after ${SECONDS_FOR_A_WAY} seconds, at: ${read("step")}\n${said}`);
			return said;
		},
	};
}

if (import.meta.main) {
	const [program, folder, ...args] = process.argv.slice(2);
	if (program === "push") playPush(folder, fs.readFileSync(0, "utf8"));
	else if (program === "gh") console.log(playGitHub(folder, args));
	else await playAgent(folder, args.at(-1)!);
}
