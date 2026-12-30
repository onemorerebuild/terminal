// Builds approved tickets, several at the same time, see WORKFLOW.md.
// Runs on its own, an approved ticket starts it.
import * as fs from "node:fs";
import * as path from "node:path";
import {
	branchOf, checkAccount, command, git, lock, logs, longCommand, makeWorktree, move, newBug, newTicket, openPullRequest, openTickets, progressOf, project,
	pullRequestOf, readTicket, report, root, sessions, signal, take, tidy, tidyFeature, treeOf, trees, waitingTickets, writeTicket, type FullTicket,
} from "./github.ts";
import { changedBy, featureTree, keep, putIn, startOfTicket, takeOut } from "./branches.ts";
import { deliveryOf, featureText, fill, isSerious, nextJobs, personal, resultWithoutReview, ticketOfFinding, type Finding, type Job, type News, type Ticket } from "./rules.ts";
import { buildAndReview, builderPrompt, newLoop, reviewPrompt, type Loop } from "./loop.ts";
import { agentArgs, readProfile, toolProblemIn, type Profile, type Step } from "./profiles.ts";
import { keepBusy, oneAtATime } from "./schedule.ts";
import { agentsAtOnce, difficultyModels, difficultyNames, featureReviewModel, oneHigher, pullRequestTemplate, ticketTemplate } from "./templates.ts";

const AGENT_MINUTES = 60;
const TEST_MINUTES = 30;
const LOOK_AT_BOARD = 60_000;
const LOOK_FOR_MERGE = 60_000;

const tell = (kind: News["kind"], text: string, tickets: number[] = []) => fs.appendFileSync(signal, `${JSON.stringify({ kind, text, tickets })}\n`);
const wait = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds));

class Problem extends Error {}
/** A stop that only the user can end, by choosing. */
class Choice extends Problem {}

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

async function agent(tree: string, number: number, role: "build" | "review" | "feature", profile: Profile & { model: string }, prompt: string, session: string): Promise<void> {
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

async function builder(ticket: FullTicket, { harder }: Loop, prompt: string): Promise<void> {
	const { number, difficulty } = ticket;
	const model = modelsOf(harder ? { ...ticket, difficulty: fromTeam(() => oneHigher(root, difficulty!)) } : ticket).build;
	const session = harder ? `${number}-build-2` : `${number}-build`;
	await report(number, { build: session, question: undefined, problem: undefined });
	await attempt(agent(treeOf(ticket), number, "build", { ...profileOf("build"), model }, prompt, session), "the builder stopped");
	const { question } = progressOf(number);
	if (question) throw new Choice(`the builder asks: ${question}`);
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
	await report(number, { branch: branchOf(ticket), review: undefined, last: undefined, built: undefined, order: undefined, problem: undefined });
	return finish(ticket, start, progressOf(number).loop ?? newLoop());
}

/** What the builder gets when its ticket can not be put in its feature. */
type ComeBack = { prompt: string; wanted: string };

async function finish(ticket: FullTicket, start: string, loop: Loop, comeBack?: ComeBack): Promise<string | undefined> {
	const { number } = ticket;
	const branch = branchOf(ticket);
	const tree = treeOf(ticket);
	const here = (...args: string[]) => command("git", args, tree);
	const reviewModel = modelsOf(ticket).review;

	const outcome = await buildAndReview(loop, {
		build: async () => {
			await builder(ticket, loop, comeBack?.prompt ?? builderPrompt(loop, start));
			if (comeBack) await attempt(here("merge-base", "--is-ancestor", comeBack.wanted, "HEAD"), "the branch of the feature is not merged in");
			comeBack = undefined;
			if (!(await here("log", "--oneline", `${start}..HEAD`))) throw new Problem("there is no commit");
			await allCommitted(tree);
			if (!reviewModel) await takeUpdateAsResult(number);
		},
		review: async () => (reviewModel ? review(ticket, start, reviewModel, loop.found) : []),
		save: () => report(number, { loop }),
	});
	if (outcome === "choose") throw new Choice(`after ${loop.failed} reviews it is still not right: ${loop.open.map(({ wrong }) => wrong).join("; ")}`);
	await check(tree, start, path.join(logs, `${number}-test.log`));
	if (ticket.feature) return void (await putInFeature(ticket, start));
	await attempt(alone("git", () => here("push", "-q", "origin", branch)), "the push was refused");
	const closes = { part: "Tickets", text: `Closes #${number}. Sessions: ${sessions(progressOf(number))}.` };
	const body = fill(pullRequestTemplate(), [...progressOf(number).result!, closes]);
	await attempt(openPullRequest(ticket.title, branch, body), "the pull request was refused");
	await move(number, "Testing");
	return branch;
}

async function allCommitted(tree: string): Promise<void> {
	if (await command("git", ["status", "--porcelain"], tree)) throw new Problem("there are changes without a commit");
}

/** Gives what the reviewer found. */
async function judge(tree: string, number: number, role: "review" | "feature", model: string, prompt: string): Promise<Finding[]> {
	await allCommitted(tree);
	const session = `${number}-review-${Date.now()}`;
	await report(number, { review: session, problem: undefined, result: undefined, found: undefined });
	const reviewer = { ...profileOf("review"), model };
	const changed = await changedBy(tree, () => attempt(agent(tree, number, role, reviewer, prompt, session), "the reviewer stopped"));
	if (changed) throw new Problem("the reviewer changed files or commits, so its review does not count");
	const { found } = progressOf(number);
	if (!found) throw new Problem("the reviewer gave no result");
	return found;
}

const lesserToIdeas = async (found: Finding[], label: string, number: number) => {
	for (const finding of found.filter((finding) => !isSerious(finding)))
		await newBug(finding.wrong, ticketOfFinding(ticketTemplate("Bug"), finding), label, number);
};

async function review(ticket: FullTicket, start: string, model: string, before: Finding[]): Promise<Finding[]> {
	const found = await judge(treeOf(ticket), ticket.number, "review", model, reviewPrompt(start, before));
	await lesserToIdeas(found, ticket.label, ticket.number);
	return found;
}

async function takeUpdateAsResult(number: number): Promise<void> {
	const { last } = progressOf(number);
	if (!last) throw new Problem("the builder gave no update");
	await report(number, { problem: undefined, result: resultWithoutReview(last) });
}

/** What has to be true of every branch before it goes further. */
async function check(tree: string, start: string, log: string): Promise<void> {
	const here = (...args: string[]) => command("git", args, tree);
	await allCommitted(tree);
	await attempt(longCommand("devenv", ["test"], tree, log, TEST_MINUTES), "the tests fail");

	const signers = await here("log", "--format=%G? %GS", `${start}..HEAD`);
	if (signers.split("\n").filter(Boolean).some((signer) => signer !== `G ${project.email}`)) throw new Problem("a commit has the wrong signature");

	const news = await here("log", "-p", "--diff-merges=remerge", "--format=+%B", `${start}..HEAD`);
	if (personal(news.split("\n").filter((line) => line.startsWith("+")).join("\n"))) throw new Problem("a commit has the path of a home folder");
}

/** Gives their numbers. They get the label and difficulty of the hardest ticket that was built, a feature has no difficulty. */
async function ticketsInFeature(feature: number, inIt: number[], found: Finding[]): Promise<number[]> {
	if (!found.length) return [];
	const rank = ({ difficulty }: Ticket) => fromTeam(() => difficultyNames(root)).indexOf(difficulty!);
	const [hardest] = (await openTickets()).filter((ticket) => inIt.includes(ticket.number)).sort((a, b) => rank(b) - rank(a));
	const numbers: number[] = [];
	for (const finding of found) {
		const body = ticketOfFinding(ticketTemplate("Bug"), finding);
		const number = await newTicket(finding.wrong, "Bug", body, "Ideas");
		await writeTicket(number, body, hardest.label, hardest.difficulty!, [], feature);
		numbers.push(number);
	}
	return numbers;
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

	const loop = progressOf(number).loop ?? newLoop();
	await report(number, { branch });
	const head = await command("git", ["rev-parse", "HEAD"], tree);
	const start = await command("git", ["merge-base", "origin/main", "HEAD"], tree);
	const prompt = reviewPrompt(start, loop.found, "the feature in TICKET.md as a whole, all commits together");
	const found = await judge(tree, number, "feature", featureReviewModel(root), prompt);
	await check(tree, head, path.join(logs, `${number}-test.log`));

	await lesserToIdeas(found, feature.label, number);
	const holding = await ticketsInFeature(number, inIt, found.filter(isSerious));
	await report(number, { holds: [...(progressOf(number).holds ?? []), ...holding], loop: { ...loop, found: [...loop.found, ...found] } });

	const tickets = await openTickets();
	const unbuilt = tickets.filter((ticket) => ticket.feature === number && ticket.holds && !ticket.built).map((ticket) => ticket.number);
	const first = [...new Set([...holding, ...unbuilt])];
	if (first.length) return void tell("approve", `The pull request of #${number} waits for ${first.map((ticket) => `#${ticket}`).join(", ")}`, first);

	const delivery = deliveryOf(number, inIt, tickets);
	const results = [...inIt.map((ticket) => progressOf(ticket).result!), progressOf(number).result!];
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
	const prompt = `${why} Merge ${feature} into your branch, solve this, and commit.`;
	await finish(ticket, feature, progressOf(ticket.number).loop!, { prompt, wanted });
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
	if (error instanceof Choice)
		return tell("question", `#${number} waits for you: ${problem}. Ask the user, and write what they choose in the ticket with ticket_refine. It goes on where it was when they approve it again.`, written);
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
