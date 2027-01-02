// Does one step with `pi`: node engine/agent.ts <run folder>
import { spawn } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs";
import * as path from "node:path";
import { MAIN } from "../.pi/extensions/tickets/branches.ts";
import { command, root } from "../.pi/extensions/tickets/github.ts";
import { agentArgs, withSkills } from "../.pi/extensions/tickets/profiles.ts";
import { ticketFile } from "../.pi/extensions/tickets/rules.ts";
import { type Job, jobFile, profileFile, type Result, resultFile, type Usage } from "./agreement.ts";

type Agent = NonNullable<Job["agent"]>;
type Profile = { tools: string[]; changesCode: boolean; text: string };
/** How the worktree was before the first part of the try. */
type Start = { branch: string; commit: string; files: string };
type Tokens = { input: number; output: number; cacheRead: number; cacheWrite: number; cost: { total: number } };
/** An entry of a session of `pi`, with only what is used here. */
type Entry = {
	type: string;
	usage?: Tokens;
	message?: { role: string; usage?: Tokens; durationMs?: number; toolName?: string; isError?: boolean; details?: { outcome: string; text: string } };
};

const GO_ON = "You were stopped before this step had a result. Go on where you were, and end with `step_done`.";

function readProfile(name: string): Profile {
	const [, top = "", own = ""] = fs.readFileSync(profileFile(name), "utf8").match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/) ?? [];
	const field = (key: string) => {
		const value = top.match(new RegExp(`^${key}: (.+)$`, "m"))?.[1];
		if (!value) throw new Error(`The profile ${name} has no ${key}.`);
		return value;
	};
	return {
		tools: field("tools").split(", "),
		changesCode: field("changes_code") === "yes",
		text: `${fs.readFileSync(profileFile("everyone"), "utf8").trim()}\n\n${own.trim()}`,
	};
}

function firstPrompt({ step, from, answer, runs }: Job, skills: string[]): string {
	const last = runs.at(-1);
	return [
		withSkills({ skills }, `Do the step \`${step}\` for the ticket in TICKET.md.`),
		from && `The step \`${from.step}\` sent it here with the outcome \`${from.outcome}\`:\n\n${from.text}`,
		// A fresh session does not know what the answer is about.
		answer && last?.step === step && `The last try of your step ended with the outcome \`${last.outcome}\`:\n\n${last.text}`,
		answer && `The answer of the user:\n\n${answer}`,
	]
		.filter(Boolean)
		.join("\n\n");
}

/** `pi` skips a line that was cut off too. */
function readSession(file: string): Entry[] {
	if (!fs.existsSync(file)) return [];
	return fs.readFileSync(file, "utf8").split("\n").flatMap((line) => {
		try {
			return [JSON.parse(line)];
		} catch {
			return [];
		}
	});
}

const isStarted = (session: Entry[]) => session.some(({ message }) => message?.role === "user");

async function stateOf(tree: string): Promise<Start> {
	const git = (...args: string[]) => command("git", args, tree);
	return { branch: await git("rev-parse", "--abbrev-ref", "HEAD"), commit: await git("rev-parse", "HEAD"), files: await git("status", "--porcelain") };
}

async function startOf(run: string, tree: string): Promise<Start> {
	const file = path.join(run, "start.json");
	if (!fs.existsSync(file)) writeWhole(file, await stateOf(tree));
	return JSON.parse(fs.readFileSync(file, "utf8"));
}

/** Gives whether there was something to put back. */
async function putBack(tree: string, start: Start): Promise<boolean> {
	if (JSON.stringify(await stateOf(tree)) === JSON.stringify(start)) return false;
	await command("git", ["checkout", "-q", "--force", start.branch], tree);
	await command("git", ["reset", "-q", "--hard", start.commit], tree);
	await command("git", ["clean", "-q", "-fd"], tree);
	return true;
}

/** Without `--mode json`, `pi` ends with an error when the model fails. */
async function runPi(run: string, tree: string, { profile: name, skills, model, session }: Agent, profile: Profile, prompt: string): Promise<void> {
	const args = [
		// The worktree has its own AGENTS.md and extensions, and what is built there can be broken.
		...["-p", "-na", "-nc", "--session", session],
		...["-e", path.join(import.meta.dirname, "step-done.ts")],
		...agentArgs(root, { name, model, tools: [...profile.tools, "step_done"], skills, startsWith: [], text: profile.text }),
		prompt,
	];
	const [code] = await once(spawn("pi", args, { cwd: tree, env: { ...process.env, ENGINE_RUN: run }, stdio: ["ignore", "inherit", "inherit"] }), "exit");
	if (code !== 0) throw new Error(`pi stopped with ${code}.`);
}

/** What is not committed yet counts for the try that commits it, and what a merge brings in from `main` for none. */
async function sizeOf(tree: string, start: Start): Promise<Pick<Usage, "files_changed" | "lines_changed">> {
	const log = await command("git", ["log", "--format=", "--numstat", "--no-renames", "--diff-merges=remerge", `${start.commit}..HEAD`, `^${MAIN}`], tree);
	const changes = log.split("\n").filter(Boolean).map((line) => line.split("\t"));
	return {
		files_changed: new Set(changes.map(([, , file]) => file)).size,
		// A binary file has "-" for its lines.
		lines_changed: changes.flatMap(([added, removed]) => [added, removed]).reduce((sum, lines) => sum + (Number(lines) || 0), 0),
	};
}

function costsOf(session: Entry[]): Pick<Usage, "tokens" | "cost" | "seconds"> {
	const used = session.flatMap(({ usage, message }) => usage ?? message?.usage ?? []);
	const sum = (numbers: number[]) => numbers.reduce((total, one) => total + one, 0);
	const answers = session.flatMap(({ message }) => (message?.role === "assistant" ? message : []));
	return {
		tokens: {
			input: sum(used.map(({ input }) => input)),
			output: sum(used.map(({ output }) => output)),
			cache_read: sum(used.map(({ cacheRead }) => cacheRead)),
			cache_write: sum(used.map(({ cacheWrite }) => cacheWrite)),
		},
		cost: sum(used.map(({ cost }) => cost.total)),
		seconds: Math.round(sum(answers.map(({ durationMs = 0 }) => durationMs)) / 1000),
	};
}

/** Nobody reads half of it. */
function writeWhole(file: string, content: object): void {
	fs.writeFileSync(`${file}.part`, JSON.stringify(content));
	fs.renameSync(`${file}.part`, file);
}

async function doStep(run: string): Promise<void> {
	const job: Job = JSON.parse(fs.readFileSync(jobFile(run), "utf8"));
	const { ticket, worktree, agent } = job;
	if (!agent) throw new Error(`The job of the step ${job.step} has no agent.`);
	const profile = readProfile(agent.profile);
	fs.writeFileSync(path.join(worktree, "TICKET.md"), ticketFile({ ...ticket, body: ticket.text }));
	const start = await startOf(run, worktree);
	const earlier = readSession(agent.session);

	let wasChanged = false;
	try {
		await runPi(run, worktree, agent, profile, isStarted(earlier) ? GO_ON : firstPrompt(job, agent.skills));
	} finally {
		if (!profile.changesCode) wasChanged = await putBack(worktree, start);
	}
	if (wasChanged) throw new Error(`The profile ${agent.profile} may not change the code, and it did. Its changes are gone, and its outcome does not count.`);

	const session = readSession(agent.session);
	const done = session.slice(earlier.length).findLast(({ message }) => message?.toolName === "step_done" && !message.isError)?.message?.details;
	if (!done) throw new Error("The agent stopped without step_done.");
	const usage = { model: agent.model, ...costsOf(session), ...(await sizeOf(worktree, start)) };
	writeWhole(resultFile(run), { outcome: done.outcome, text: done.text, usage } satisfies Result);
}

await doStep(path.resolve(process.argv[2]));
