// Builds approved tickets, several at the same time, see WORKFLOW.md.
// Runs on its own, an approved ticket starts it.
import * as fs from "node:fs";
import * as path from "node:path";
import {
	branchOf, checkAccount, command, git, lock, logs, longCommand, makeWorktree, move, openPullRequest, openTickets, progressOf, project,
	pullRequestOf, readTicket, report, root, sessions, signal, take, tidy, tidyFeature, treeOf, trees, waitingTickets, type FullTicket,
} from "./github.ts";
import { featureTree, keep, putIn, startOfTicket, takeOut } from "./branches.ts";
import { deliveryOf, featureText, fill, nextJobs, personal, resultWithoutReview, type Job, type News } from "./rules.ts";
import { agentArgs, BUILD_PROMPT, readProfile, toolProblemIn, type Profile, type Step } from "./profiles.ts";
import { keepBusy, oneAtATime } from "./schedule.ts";
import { agentsAtOnce, difficultyModels, featureReviewModel, pullRequestTemplate } from "./templates.ts";

const AGENT_MINUTES = 60;
const TEST_MINUTES = 30;
const LOOK_AT_BOARD = 60_000;
const LOOK_FOR_MERGE = 60_000;

const tell = (kind: News["kind"], text: string, tickets: number[] = []) => fs.appendFileSync(signal, `${JSON.stringify({ kind, text, tickets })}\n`);
const wait = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds));

class Problem extends Error {}

/** "git" is for the branches and worktrees of the main folder, a feature for its branch and worktree. */
const alone = oneAtATime();

async function attempt<T>(work: Promise<T>, problem: string): Promise<T> {
	return work.catch((error) => {
		throw error instanceof Problem ? error : new Problem(problem);
	});
}

/** Read before the agent starts, so that what is wrong in the team files is told. */
function fromTeam<T>(read: () => T): T {
	try {
		return read();
	} catch (error) {
		throw new Problem((error as Error).message);
	}
}

const profileOf = (step: Step): Profile => fromTeam(() => readProfile(root, step));
const modelsOf = ({ difficulty }: FullTicket) => fromTeam(() => difficultyModels(root, difficulty!));

async function agent(tree: string, number: number, role: "build" | "review" | "feature", profile: Profile & { model: string }, prompt: string, session = `${number}-${role}`): Promise<void> {
	const args = [
		// The worktree has its own AGENTS.md and ticket tools. An agent gets those of the main folder, what it builds can be broken.
		...["-p", "-na", "-nc", "--session-id", session],
		...["-e", path.join(import.meta.dirname, "index.ts")],
		...agentArgs(root, profile),
		prompt,
	];
	const log = path.join(logs, `${session}.log`);
	try {
		await longCommand("env", [`TICKET=${number}`, `TICKET_ROLE=${role}`, `TICKET_TOOLS=${profile.tools.join(",")}`, "pi", ...args], tree, log, AGENT_MINUTES);
	} catch (error) {
		const reason = toolProblemIn(fs.readFileSync(log, "utf8"));
		throw reason ? new Problem(reason) : error;
	}
}

async function builder(ticket: FullTicket, prompt: string): Promise<void> {
	const profile = { ...profileOf("build"), model: modelsOf(ticket).build };
	await attempt(agent(treeOf(ticket), ticket.number, "build", profile, prompt), "the builder stopped");
}

/** Gives the branch of the pull request, a ticket of a feature has none. */
async function build(ticket: FullTicket): Promise<string | undefined> {
	const { number } = ticket;
	await move(number, "Building");
	const start = await alone("git", async () => {
		const start = await startOfTicket(root, ticket);
		await makeWorktree(ticket, start);
		return start;
	});
	await report(number, { branch: branchOf(ticket), build: `${number}-build`, review: undefined, last: undefined, built: undefined, order: undefined, problem: undefined });
	await builder(ticket, BUILD_PROMPT);
	return finish(ticket, start);
}

async function finish(ticket: FullTicket, start: string): Promise<string | undefined> {
	const { number } = ticket;
	const branch = branchOf(ticket);
	const tree = treeOf(ticket);
	const here = (...args: string[]) => command("git", args, tree);

	if (!(await here("log", "--oneline", `${start}..HEAD`))) throw new Problem("there is no commit");
	const model = modelsOf(ticket).review;
	if (model) await review(ticket, start, model);
	else await takeUpdateAsResult(number);
	await check(tree, start, path.join(logs, `${number}-test.log`));
	if (ticket.feature) return void (await putInFeature(ticket, start));
	await attempt(alone("git", () => here("push", "-q", "origin", branch)), "the push was refused");
	const closes = { part: "Tickets", text: `Closes #${number}. Sessions: ${sessions(progressOf(number))}.` };
	const body = fill(pullRequestTemplate(), [...progressOf(number).result!, closes]);
	await attempt(openPullRequest(ticket.title, branch, body), "the pull request was refused");
	await move(number, "Testing");
	return branch;
}

async function review(ticket: FullTicket, start: string, model: string): Promise<void> {
	const { number } = ticket;
	await report(number, { branch: branchOf(ticket), review: `${number}-review`, problem: undefined, result: undefined });
	const reviewer = { ...profileOf("review"), model };
	const prompt = `Review TICKET.md, the commits in ${start}..HEAD. Fix what is wrong.`;
	await attempt(agent(treeOf(ticket), number, "review", reviewer, prompt), "the reviewer stopped");
	if (!progressOf(number).result) throw new Problem("the reviewer gave no result");
}

async function takeUpdateAsResult(number: number): Promise<void> {
	const { last } = progressOf(number);
	if (!last) throw new Problem("the builder gave no update");
	await report(number, { problem: undefined, result: resultWithoutReview(last) });
}

/** What has to be true of every branch before it goes further. */
async function check(tree: string, start: string, log: string): Promise<void> {
	const here = (...args: string[]) => command("git", args, tree);
	if (await here("status", "--porcelain")) throw new Problem("there are changes without a commit");
	await attempt(longCommand("devenv", ["test"], tree, log, TEST_MINUTES), "the tests fail");

	const signers = await here("log", "--format=%G? %GS", `${start}..HEAD`);
	if (signers.split("\n").filter(Boolean).some((signer) => signer !== `G ${project.email}`)) throw new Problem("a commit has the wrong signature");

	const news = await here("log", "-p", "--diff-merges=remerge", "--format=+%B", `${start}..HEAD`);
	if (personal(news.split("\n").filter((line) => line.startsWith("+")).join("\n"))) throw new Problem("a commit has the path of a home folder");
}

/** Reviews what is built of a feature as a whole, and gives the branch of the pull request when nothing holds it. */
async function deliver(number: number): Promise<string | undefined> {
	const feature = await readTicket(number);
	const of = { feature: number, featureTitle: feature.title };
	const { branch, tree } = await alone("git", async () => {
		// The last pull request can be merged without being cleaned up yet.
		await git("fetch", "-q", "--prune", "origin");
		await tidyFeature((await startOfTicket(root, of)).replace("/", "-"));
		const branch = await startOfTicket(root, of);
		return { branch, tree: await featureTree(root, trees, branch) };
	});
	const inIt = (await openTickets()).filter((ticket) => ticket.feature === number && ticket.built).map((ticket) => ticket.number);
	const texts = await Promise.all(inIt.map(async (ticket) => `# Ticket ${ticket}\n\n${(await readTicket(ticket)).body}`));
	fs.writeFileSync(path.join(tree, "TICKET.md"), [`# Feature ${number}: ${feature.title}`, feature.body, ...texts].join("\n\n"));

	const session = `${number}-review-${Date.now()}`;
	await report(number, { branch, review: session, problem: undefined, result: undefined });
	const before = await command("git", ["rev-parse", "HEAD"], tree);
	const start = await command("git", ["merge-base", "origin/main", "HEAD"], tree);
	const prompt = `Review the feature in TICKET.md as a whole, all commits in ${start}..HEAD together. Repair what is small.`;
	const reviewer = { ...profileOf("review"), model: featureReviewModel(root) };
	await attempt(agent(tree, number, "feature", reviewer, prompt, session), "the reviewer stopped");
	const { result } = progressOf(number);
	if (!result) throw new Problem("the reviewer gave no result");
	await check(tree, before, path.join(logs, `${number}-test.log`));

	const tickets = await openTickets();
	const first = tickets.filter((ticket) => ticket.feature === number && ticket.holds && !ticket.built);
	if (first.length) return void tell("approve", `The pull request of #${number} waits for ${first.map((ticket) => `#${ticket.number}`).join(", ")}`, first.map((ticket) => ticket.number));

	const delivery = deliveryOf(number, inIt, tickets);
	const results = [...inIt.map((ticket) => progressOf(ticket).result!), result];
	const body = featureText(pullRequestTemplate(), number, feature.body, results, delivery, sessions(progressOf(number)));
	await attempt(alone("git", () => command("git", ["push", "-q", "origin", branch], tree)), "the push was refused");
	await attempt(openPullRequest(feature.title, branch, body), "the pull request was refused");
	await report(number, { delivery, deliver: undefined });
	for (const ticket of [...inIt, ...(delivery.closesFeature ? [number] : [])]) await move(ticket, "Testing");
	return branch;
}

async function putInFeature(ticket: FullTicket, feature: string): Promise<void> {
	const why = await alone(`feature-${ticket.feature}`, () => tryToPutIn(ticket, feature));
	if (why) await goBack(ticket, feature, why);
}

/** Gives why the builder has to take the ticket back, or nothing when it is in. */
async function tryToPutIn(ticket: FullTicket, feature: string): Promise<string | undefined> {
	const { number } = ticket;
	const branch = branchOf(ticket);
	const tree = await alone("git", () => featureTree(root, trees, feature));
	const collided = await putIn(tree, feature, branch, `Ticket ${number}: into the branch of its feature`);
	if (collided.length) {
		const files = collided.join(", ");
		await report(number, { order: `it collides with another ticket in ${files}.` });
		return `Your branch collides with ${feature} in ${files}.`;
	}
	const log = path.join(logs, `${number}-feature-test.log`);
	try {
		await longCommand("devenv", ["test"], tree, log, TEST_MINUTES);
	} catch {
		await takeOut(tree, feature);
		return `The full test fails when your branch is in ${feature}, see ${log}.`;
	}
	await keep(tree, feature);
	await report(number, { built: true });
	// A delivery that stopped is tried again with what is built now.
	if (progressOf(ticket.feature!).problem) await report(ticket.feature!, { problem: undefined });
	await alone("git", async () => {
		await git("worktree", "remove", treeOf(ticket));
		await git("branch", "-q", "-D", branch);
	});
}

async function goBack(ticket: FullTicket, feature: string, why: string): Promise<void> {
	// Other tickets can be put in while the builder works.
	const wanted = await git("rev-parse", feature);
	await builder(ticket, `${why} Merge ${feature} into your branch, solve this, and commit.`);
	await attempt(command("git", ["merge-base", "--is-ancestor", wanted, "HEAD"], treeOf(ticket)), "the branch of the feature is not merged in");
	await finish(ticket, feature);
}

async function waitForMerges(branches: string[]): Promise<void> {
	let open = branches;
	while (open.length) {
		await wait(LOOK_FOR_MERGE);
		const states = await Promise.all(open.map(async (branch) => (await pullRequestOf(branch))?.state)).catch(() => undefined);
		if (!states || states.every((state) => state === "OPEN")) continue;
		// Nothing is cleaned up while other tickets are built, so what is not done now is done later.
		const done = await tidy().catch(console.error);
		if (done?.length) tell("merged", `Cleaned up ${done.map((number) => `#${number}`).join(", ")}`);
		const isWaiting = (branch: string) =>
			branch.startsWith("feature/")
				? !!progressOf(Number.parseInt(branch.slice("feature/".length))).delivery
				: fs.existsSync(path.join(trees, branch.replace("ticket/", "")));
		open = open.filter((branch, index) => states[index] !== "CLOSED" && isWaiting(branch));
	}
}

async function stop(error: unknown, number?: number): Promise<void> {
	const problem = error instanceof Problem ? error.message : "an unexpected problem, see the log";
	console.error(error);
	// What is not written at the ticket can not be seen as solved later.
	const written = number ? await report(number, { problem }).then(() => [number], (error) => (console.error(error), [])) : [];
	tell("stopped", number ? `Stopped at #${number}: ${problem}` : `Stopped: ${problem}`, written);
}

const branches: string[] = [];

async function due(busy: number[]): Promise<Job[]> {
	try {
		const jobs = nextJobs(await waitingTickets(), await openTickets(), project.agent, busy, agentsAtOnce(root));
		if (jobs.length) await alone("git", () => git("fetch", "-q", "--prune", "origin"));
		return jobs;
	} catch (error) {
		// While agents work it looks again later, that is not a stop.
		if (!busy.length) throw error;
		console.error(error);
		return [];
	}
}

async function run({ number, review }: Job): Promise<void> {
	try {
		const branch = review
			? await alone(`feature-${number}`, () => deliver(number))
			: await build(await readTicket(number));
		if (!branch) return;
		branches.push(branch);
		const { delivery } = progressOf(number);
		const inIt = review ? [...delivery!.tickets, ...(delivery!.closesFeature ? [number] : [])] : [number];
		tell("test", `Ready to review: #${number}`, inIt);
	} catch (error) {
		await stop(error, number);
		// What could not be moved on the board is still due, it is not tried again right away.
		await wait(LOOK_AT_BOARD);
	}
}

// Another window of pi was first.
if (!take(lock)) process.exit();
try {
	await checkAccount();
	await keepBusy(due, run, LOOK_AT_BOARD);
} catch (error) {
	await stop(error);
} finally {
	fs.rmSync(lock, { force: true });
}
await waitForMerges(branches);
