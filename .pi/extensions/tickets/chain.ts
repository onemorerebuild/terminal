// Builds tickets one after another, see WORKFLOW.md.
// Runs on its own, an approved ticket starts it.
import * as fs from "node:fs";
import * as path from "node:path";
import {
	branchOf, checkAccount, command, git, lock, logs, longCommand, makeWorktree, move, openPullRequest, openTickets, progressOf, project,
	pullRequestOf, readTicket, report, root, signal, take, tidy, treeOf, trees, type FullTicket,
} from "./github.ts";
import { featureTree, putIn, startOfTicket, takeOut } from "./branches.ts";
import { mayStart, personal, type News } from "./rules.ts";

const BUILDER = "anthropic/claude-sonnet-5-6:medium";
const REVIEWER = "anthropic/claude-opus-5-6:medium";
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

async function agent(tree: string, number: number, role: "build" | "review", model: string, prompt: string): Promise<void> {
	const session = `${number}-${role}`;
	const args = [
		// The worktree has its own AGENTS.md and ticket tools. An agent gets those of the main folder, what it builds can be broken.
		...["-p", "-na", "-nc", "--model", model, "--session-id", session],
		...["-e", path.join(import.meta.dirname, "index.ts")],
		...["--append-system-prompt", path.join(root, "tools/builder.md"), prompt],
	];
	await longCommand("env", [`TICKET=${number}`, `TICKET_ROLE=${role}`, "pi", ...args], tree, path.join(logs, `${session}.log`), AGENT_MINUTES);
}

const builder = (ticket: FullTicket, prompt: string) =>
	attempt(agent(treeOf(ticket), ticket.number, "build", BUILDER, prompt), "the builder stopped");

/** Gives the branch of the pull request, a ticket of a feature has none. */
async function build(ticket: FullTicket): Promise<string | undefined> {
	const { number } = ticket;
	await move(number, "Building");
	const start = await startOfTicket(root, ticket);
	await makeWorktree(ticket, start);
	await report(number, { branch: branchOf(ticket), build: `${number}-build`, built: undefined, order: undefined, problem: undefined });
	await builder(ticket, "Build TICKET.md.");
	return finish(ticket, start);
}

async function finish(ticket: FullTicket, start: string): Promise<string | undefined> {
	const { number } = ticket;
	const branch = branchOf(ticket);
	const tree = treeOf(ticket);
	const here = (...args: string[]) => command("git", args, tree);

	if (!(await here("log", "--oneline", `${start}..HEAD`))) throw new Problem("there is no commit");
	await report(number, { branch, review: `${number}-review`, problem: undefined, result: undefined });
	await attempt(
		agent(tree, number, "review", REVIEWER, `Review TICKET.md, the commits in ${start}..HEAD. Fix what is wrong.`),
		"the reviewer stopped",
	);
	if (!progressOf(number).result) throw new Problem("the reviewer gave no result");
	if (await here("status", "--porcelain")) throw new Problem("there are changes without a commit");
	await attempt(longCommand("devenv", ["test"], tree, path.join(logs, `${number}-test.log`), TEST_MINUTES), "the tests fail");

	const signers = await here("log", "--format=%G? %GS", `${start}..HEAD`);
	if (signers.split("\n").some((signer) => signer !== `G ${project.email}`)) throw new Problem("a commit has the wrong signature");

	const news = await here("log", "-p", "--diff-merges=remerge", "--format=+%B", `${start}..HEAD`);
	if (personal(news.split("\n").filter((line) => line.startsWith("+")).join("\n"))) throw new Problem("a commit has the path of a home folder");

	if (ticket.feature) return void (await putInFeature(ticket, start));
	await attempt(here("push", "-q", "origin", branch), "the push was refused");
	await attempt(openPullRequest(ticket, branch), "the pull request was refused");
	await move(number, "Testing");
	return branch;
}

async function putInFeature(ticket: FullTicket, feature: string): Promise<void> {
	const { number } = ticket;
	const branch = branchOf(ticket);
	const tree = await featureTree(root, trees, feature);
	const { before, collided } = await putIn(tree, branch, `Ticket ${number}: into the branch of its feature`);
	if (collided.length) {
		const files = collided.join(", ");
		await report(number, { order: `it collides with another ticket in ${files}.` });
		return goBack(ticket, feature, `Your branch collides with ${feature} in ${files}.`);
	}
	const log = path.join(logs, `${number}-feature-test.log`);
	try {
		await longCommand("devenv", ["test"], tree, log, TEST_MINUTES);
	} catch {
		await takeOut(tree, before);
		return goBack(ticket, feature, `The full test fails when your branch is in ${feature}, see ${log}.`);
	}
	await report(number, { built: true });
	await git("worktree", "remove", treeOf(ticket));
	await git("branch", "-q", "-D", branch);
}

async function goBack(ticket: FullTicket, feature: string, why: string): Promise<void> {
	await builder(ticket, `${why} Merge ${feature} into your branch, solve this, and commit.`);
	await attempt(command("git", ["merge-base", "--is-ancestor", feature, "HEAD"], treeOf(ticket)), "the branch of the feature is not merged in");
	await finish(ticket, feature);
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

const numbers = process.argv.slice(2);
const branches: string[] = [];
const ready: number[] = [];
// Another window of pi was first.
if (!take(lock)) process.exit();
try {
	await checkAccount();
	await git("fetch", "-q", "--prune", "origin");
	for (const number of numbers) {
		const ticket = await readTicket(Number(number));
		if (!mayStart(ticket, await openTickets(), project.agent)) continue;
		try {
			const branch = await build(ticket);
			if (!branch) continue;
			branches.push(branch);
			ready.push(ticket.number);
		} catch (error) {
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
