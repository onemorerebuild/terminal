// Builds tickets one after another, or finishes one that the main agent built, see WORKFLOW.md.
// Runs on its own, an approved ticket or `ticket_finish` starts it.
import * as fs from "node:fs";
import * as path from "node:path";
import {
	branchOf, checkAccount, command, git, lock, logs, longCommand, makeWorktree, move, openPullRequest, project,
	pullRequestOf, readTicket, report, root, signal, take, tidy, treeOf, trees, type FullTicket,
} from "./github.ts";
import { personal, wrongToBuild, wrongToFinish, type News } from "./rules.ts";

const BUILDER = "anthropic/claude-sonnet-5-6:medium";
const REVIEWER = "anthropic/claude-opus-5-6:medium";
const HIDDEN = ["AGENTS.md", "WORKFLOW.md", "PLAN.md", ".pi/", "tools/"];
const AGENT_MINUTES = 60;
const TEST_MINUTES = 30;
const LOOK_FOR_MERGE = 60_000;
const LOOK_FOR_TURN = 5_000;

const tell = (kind: News["kind"], text: string) => fs.appendFileSync(signal, `${JSON.stringify({ kind, text })}\n`);
const wait = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds));

class Problem extends Error {}

async function attempt<T>(work: Promise<T>, problem: string): Promise<T> {
	return work.catch(() => {
		throw new Problem(problem);
	});
}

async function agent(tree: string, number: number, session: string, model: string, prompt: string): Promise<void> {
	const args = [
		// The worktree of the main agent also has AGENTS.md and the ticket tools, those are not for a reviewer.
		...["-p", "-na", "-nc", "--model", model, "--session-id", session],
		...["-e", path.join(import.meta.dirname, "index.ts")],
		...["--append-system-prompt", path.join(root, "tools/builder.md"), prompt],
	];
	await longCommand("env", [`TICKET=${number}`, "pi", ...args], tree, path.join(logs, `${session}.log`), AGENT_MINUTES);
}

const startOf = (base: string) => (base === "main" ? "origin/main" : base);

async function build(ticket: FullTicket, base: string): Promise<string> {
	const { number } = ticket;
	await move(number, "Building");
	const tree = await makeWorktree(ticket, startOf(base), HIDDEN);
	await report(number, { branch: branchOf(ticket), build: `${number}-build`, problem: undefined });
	await attempt(
		agent(tree, number, `${number}-build`, BUILDER, "Build TICKET.md."),
		"the builder stopped",
	);
	return finish(ticket, base);
}

async function finish(ticket: FullTicket, base: string): Promise<string> {
	const { number } = ticket;
	const branch = branchOf(ticket);
	const tree = treeOf(ticket);
	const start = startOf(base);
	const here = (...args: string[]) => command("git", args, tree);

	if (!(await here("log", "--oneline", `${start}..HEAD`))) throw new Problem("there is no commit");
	await report(number, { branch, review: `${number}-review`, problem: undefined });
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

async function stop(error: unknown, number?: number): Promise<void> {
	const problem = error instanceof Problem ? error.message : "an unexpected problem, see the log";
	console.error(error);
	if (number) await report(number, { problem }).catch(console.error);
	tell("stopped", number ? `Stopped at #${number}: ${problem}` : `Stopped: ${problem}`);
}

const [task, ...numbers] = process.argv.slice(2);
const [work, wrongTo] = task === "finish" ? [finish, wrongToFinish] : [build, wrongToBuild];
const branches: string[] = [];
const ready: number[] = [];
const failed = new Set<number>();
while (!take(lock)) {
	// Another window of pi was first.
	if (task === "build") process.exit();
	await wait(LOOK_FOR_TURN);
}
try {
	await checkAccount();
	await git("fetch", "-q", "--prune", "origin");
	// The text that is approved now is what is built.
	const tickets = await Promise.all(numbers.map((number) => readTicket(Number(number))));
	const wrong = tickets.map((ticket) => wrongTo(ticket, project.agent)).find(Boolean);
	if (wrong) throw new Problem(wrong);
	let base = "main";
	for (const ticket of tickets) {
		if (ticket.blockers.some((other) => failed.has(other))) {
			failed.add(ticket.number);
			continue;
		}
		try {
			base = await work(ticket, base);
			branches.push(base);
			ready.push(ticket.number);
		} catch (error) {
			failed.add(ticket.number);
			await stop(error, ticket.number);
		}
	}
} catch (error) {
	await stop(error);
} finally {
	if (ready.length) tell("ready", `Ready to review: ${ready.map((number) => `#${number}`).join(", ")}`);
	fs.rmSync(lock, { force: true });
}
await waitForMerges(branches);
