// The real chain with real git, in a temporary folder. Only GitHub and the agents are played, by this same file.
import { execFile, spawn, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { promisify } from "node:util";

const EMAIL = "after@thelastrebuild.net";
const NAME = "AfterTheLastRebuild";

export type Played = { number: number; title: string; body: string; feature?: number; isFeature?: boolean; type?: string; waitsFor?: number[] };

const WORKFLOW = path.resolve(import.meta.dirname, "../../../.github/workflows/test.yml");

/** If `test.yml` starts a run: at the push of this branch, or for a pull request to this branch. */
export function startsRun(event: string, branch: string): boolean {
	const branches = fs.readFileSync(WORKFLOW, "utf8").match(new RegExp(`^  ${event}:\\n    branches: \\[(.*)\\]$`, "m"))![1];
	return branches.split(",").some((pattern) => path.matchesGlob(branch, pattern.trim().replaceAll('"', "")));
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
		return "";
	}
	if (command === "run list") {
		const [event, branch] = [after("--event"), after("--branch")];
		const isOpen = () => read(`pr-${branch.match(/\d+/)![0]}`).includes('"OPEN"');
		const canBeMerged = () => spawnSync("git", ["merge-tree", "--write-tree", "origin/main", after("--commit")], { cwd: file("repo") }).status === 0;
		const starts = event === "push" ? startsRun(event, branch) : isOpen() && canBeMerged() && startsRun(event, "main");
		// The chain would wait for it forever, so the run of the chain ends here.
		if (!starts) {
			write("never", `test.yml starts no run at the ${event} of ${branch}`);
			return "[]";
		}
		fs.appendFileSync(file("runs"), `${event} ${branch}\n`);
		const run = `run-${after("--commit")}`;
		if (!read(run)) write(run, next(`ci-${after("--branch").match(/\d+/)![0]}`) || "success");
		// No run ever starts for the branch.
		if (read(run) === "never") return "[]";
		return JSON.stringify([{ databaseId: 1, status: "completed", conclusion: read(run), attempt: 1 }]);
	}
	if (command === "run view") return "test\tcargo\t2026-01-01T00:00:00Z error: could not compile `core`";
	if (command === "pr list") return read(`pr-${after("--head").match(/\d+/)![0]}`) || "[]";
	if (command === "pr create") {
		const number = after("--head").match(/\d+/)![0];
		const url = `https://example.com/pull/${number}`;
		write(`pr-${number}`, JSON.stringify([{ url, state: "OPEN" }]));
		return url;
	}
	if (command === "pr view") return JSON.stringify({ mergeable: next(`mergeable-${args[2].split("/").pop()}`) || "MERGEABLE" });
	return "";
}

async function playAgent(folder: string): Promise<void> {
	const { next, write } = inFolder(folder);
	const { command, progressOf, saveProgress } = await import("./github.ts");
	const number = Number(process.env.TICKET);
	const does = next(`${process.env.TICKET_ROLE}-${number}`);
	if (process.env.TICKET_ROLE === "build") {
		if (does === "asks") return saveProgress(number, { question: "Which one?" });
		if (does === "closes") write(`pr-${number}`, JSON.stringify([{ state: "CLOSED" }]));
		const file = `work-${number}`;
		if (does === "main moves") {
			// The same file with other words, so that the work of the builder collides with it.
			const git = (...args: string[]) => command("git", args, process.cwd());
			const branch = await git("branch", "--show-current");
			await git("checkout", "-q", "--detach", "origin/main");
			fs.writeFileSync(file, "other\n");
			await git("add", file);
			await git("commit", "-q", "-m", "moves main");
			await git("push", "-q", "origin", "HEAD:main");
			await git("checkout", "-q", branch);
		}
		fs.appendFileSync(file, "more\n");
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
	for (const [name, value] of [["user.name", NAME], ["user.email", EMAIL], ["commit.gpgsign", "true"], ["gpg.format", "ssh"], ["user.signingkey", key], ["gpg.ssh.allowedSignersFile", `${key}.signers`]])
		await git("config", name, value);
	await git("add", ".");
	await git("commit", "-q", "-m", "start");
	await command("git", ["init", "-q", "--bare", file("origin")], folder);
	await git("remote", "add", "origin", file("origin"));
	await git("push", "-q", "origin", "main");

	const scripted = (script: string) =>
		spawn("node", [path.join(repo, ".pi/extensions/tickets", script)], { env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}` } });

	return {
		/** A script leaves what it knows here: `building`, `chain.log` or the progress of a ticket, `1.json`. */
		logged: (name: string) => (fs.existsSync(path.join(logs, name)) ? fs.readFileSync(path.join(logs, name), "utf8") : ""),
		log: (name: string, text: string) => fs.writeFileSync(path.join(logs, name), text),
		/** Runs the chain until `isThere`, for a wait that never ends. Gives how to stop it. */
		async runUntil(isThere: () => boolean): Promise<() => Promise<unknown>> {
			const chain = scripted("chain.ts");
			let said = "";
			for (const stream of [chain.stdout, chain.stderr]) stream.on("data", (text) => (said += text));
			const ended = new Promise((done) => chain.on("exit", done));
			while (!isThere()) {
				if (chain.exitCode !== null) throw new Error(`The chain ended before that: ${said}`);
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
			const env = { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}` };
			return JSON.parse((await promisify(execFile)("node", ["--input-type=module", "-e", work], { env })).stdout);
		},
		drag: (number: number, column: string) => write(`column-${number}`, column),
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
			while (fs.existsSync(lock) && !exited.now && !read("never")) await new Promise((done) => setTimeout(done, 20));
			chain.kill();
			await ended;
			if (read("never")) throw new Error(read("never"));
			return said;
		},
	};
}

if (import.meta.main) {
	const [program, folder, ...args] = process.argv.slice(2);
	if (program === "gh") console.log(playGitHub(folder, args));
	else await playAgent(folder);
}
