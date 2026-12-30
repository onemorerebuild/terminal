// Builds tickets one after another, see WORKFLOW.md. Runs on its own, `ticket_build` starts it.
import * as fs from "node:fs";
import * as path from "node:path";
import {
	checkAccount, command, git, lock, logs, longCommand, move, openPullRequest, project, pullRequestOf,
	readTicket, report, root, signal, tidy, trees, type FullTicket,
} from "./github.ts";
import { folderName, personal, wrongToBuild, type News } from "./rules.ts";

const BUILDER = "anthropic/claude-sonnet-5-6:medium";
const REVIEWER = "anthropic/claude-opus-5-6:medium";
const HIDDEN = ["AGENTS.md", "WORKFLOW.md", "PLAN.md", ".pi/", "tools/"];
const AGENT_MINUTES = 60;
const TEST_MINUTES = 30;
const LOOK_FOR_MERGE = 60_000;

const tell = (kind: News["kind"], text: string) => fs.appendFileSync(signal, `${JSON.stringify({ kind, text })}\n`);
const wait = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds));

class Problem extends Error {}

async function attempt<T>(work: Promise<T>, problem: string): Promise<T> {
	return work.catch(() => {
		throw new Problem(problem);
	});
}

async function makeWorktree(ticket: FullTicket, folder: string, base: string): Promise<string> {
	const tree = path.join(trees, folder);
	// After a problem the work goes on where it stopped.
	if (!fs.existsSync(tree)) {
		await git("worktree", "add", "-q", "--no-checkout", tree, "-b", `ticket/${folder}`, base);
		await command("git", ["sparse-checkout", "set", "--no-cone", "/*", ...HIDDEN.map((name) => `!/${name}`)], tree);
		await command("git", ["checkout", "-q"], tree);
	}
	fs.writeFileSync(path.join(tree, "TICKET.md"), `# Ticket ${ticket.number}: ${ticket.title}\n\n${ticket.body}\n`);
	return tree;
}

async function agent(tree: string, number: number, session: string, model: string, prompt: string): Promise<void> {
	const args = [
		...["-p", "-a", "--model", model, "--session-id", session],
		...["-e", path.join(import.meta.dirname, "index.ts")],
		...["--append-system-prompt", path.join(root, "tools/builder.md"), prompt],
	];
	await longCommand("env", [`TICKET=${number}`, "pi", ...args], tree, path.join(logs, `${session}.log`), AGENT_MINUTES);
}

async function build(ticket: FullTicket, base: string): Promise<string> {
	const { number } = ticket;
	const folder = folderName(number, ticket.title);
	const branch = `ticket/${folder}`;
	const start = base === "main" ? "origin/main" : base;
	const tree = await makeWorktree(ticket, folder, start);
	const here = (...args: string[]) => command("git", args, tree);

	await move(number, "Building");
	await report(number, { branch, build: `${number}-build`, problem: undefined });
	await attempt(
		agent(tree, number, `${number}-build`, BUILDER, "Build TICKET.md."),
		"the builder stopped",
	);
	if (!(await here("log", "--oneline", `${start}..HEAD`))) throw new Problem("the builder has no commit");

	await report(number, { review: `${number}-review` });
	await attempt(
		agent(tree, number, `${number}-review`, REVIEWER, `Review TICKET.md, the commits in ${start}..HEAD. Fix what is wrong.`),
		"the reviewer stopped",
	);
	if (await here("status", "--porcelain")) throw new Problem("there are changes without a commit");
	await attempt(longCommand("devenv", ["test"], tree, path.join(logs, `${number}-test.log`), TEST_MINUTES), "the tests fail");

	const signers = await here("log", "--format=%G? %GS", `${start}..HEAD`);
	if (signers.split("\n").some((signer) => signer !== `G ${project.email}`)) throw new Problem("a commit has the wrong signature");

	const news = await here("log", "-p", "--format=+%B", `${start}..HEAD`);
	if (personal(news.split("\n").filter((line) => line.startsWith("+")).join("\n"))) throw new Problem("a commit has the path of a home folder");

	await attempt(here("push", "-q", "origin", branch), "the push was refused");
	await attempt(openPullRequest(ticket, branch, base), "the pull request was refused");
	await move(number, "Testing");
	return branch;
}

async function waitForMerges(branches: string[]): Promise<void> {
	let open = branches;
	while (open.length) {
		await wait(LOOK_FOR_MERGE);
		const states = await Promise.all(open.map(async (branch) => (await pullRequestOf(branch))?.state)).catch(() => undefined);
		if (!states || states.every((state) => state === "OPEN")) continue;
		// GitHub needs a moment to move the next pull request to main, so what is not done now is done later.
		const done = await tidy().catch(console.error);
		if (done?.length) tell("merged", `Cleaned up ${done.map((number) => `#${number}`).join(", ")}`);
		const isWaiting = (branch: string) => fs.existsSync(path.join(trees, branch.replace("ticket/", "")));
		open = open.filter((branch, index) => states[index] !== "CLOSED" && isWaiting(branch));
	}
}

const branches: string[] = [];
const ready: number[] = [];
let busy = 0;
try {
	await checkAccount();
	await git("fetch", "-q", "--prune", "origin");
	// The text that is approved now is what is built.
	const tickets = await Promise.all(process.argv.slice(2).map((number) => readTicket(Number(number))));
	const wrong = tickets.map((ticket) => wrongToBuild(ticket, project.agent)).find(Boolean);
	if (wrong) throw new Problem(wrong);
	let base = "main";
	for (const ticket of tickets) {
		busy = ticket.number;
		base = await build(ticket, base);
		branches.push(base);
		ready.push(ticket.number);
	}
} catch (error) {
	const problem = error instanceof Problem ? error.message : "an unexpected problem, see the log";
	console.error(error);
	if (busy) await report(busy, { problem }).catch(console.error);
	tell("stopped", busy ? `Stopped at #${busy}: ${problem}` : `Stopped: ${problem}`);
} finally {
	if (ready.length) tell("ready", `Ready to review: ${ready.map((number) => `#${number}`).join(", ")}`);
	fs.rmSync(lock, { force: true });
}
await waitForMerges(branches);
