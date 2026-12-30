// Builds tickets one after another, see WORKFLOW.md. Runs on its own, `ticket_build` starts it.
import * as fs from "node:fs";
import * as path from "node:path";
import {
	checkAccount, command, git, logs, move, openPullRequest, project, pullRequestOf,
	readTicket, report, root, signal, tidy, trees, type FullTicket,
} from "./github.ts";
import { folderName } from "./rules.ts";

const BUILDER = "anthropic/claude-sonnet-5-6:medium";
const REVIEWER = "anthropic/claude-opus-5-6:medium";
const HIDDEN = ["AGENTS.md", "WORKFLOW.md", "PLAN.md", "README.md", ".pi/", "tools/"];
const LOOK_FOR_MERGE = 60_000;

const tell = (text: string) => fs.writeFileSync(signal, `${text}\n`);
const wait = (milliseconds: number) => new Promise((done) => setTimeout(done, milliseconds));

class Problem extends Error {}

async function attempt<T>(work: Promise<T>, problem: string): Promise<T> {
	return work.catch(() => {
		throw new Problem(problem);
	});
}

async function makeWorktree(ticket: FullTicket, folder: string, base: string): Promise<string> {
	const tree = path.join(trees, folder);
	await git("worktree", "add", "-q", "--no-checkout", tree, "-b", `ticket/${folder}`, base);
	await command("git", ["sparse-checkout", "set", "--no-cone", "/*", ...HIDDEN.map((name) => `!/${name}`)], tree);
	await command("git", ["checkout", "-q"], tree);
	fs.writeFileSync(path.join(tree, "TICKET.md"), `# Ticket ${ticket.number}: ${ticket.title}\n\n${ticket.body}\n`);
	return tree;
}

async function agent(tree: string, number: number, session: string, model: string, prompt: string): Promise<void> {
	const args = [
		...["-p", "-a", "--model", model, "--session-id", session],
		...["-e", path.join(import.meta.dirname, "index.ts")],
		...["--append-system-prompt", path.join(root, "tools/builder.md"), prompt],
	];
	const said = await command("env", [`TICKET=${number}`, "pi", ...args], tree);
	fs.writeFileSync(path.join(logs, `${session}.log`), said);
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
		agent(tree, number, `${number}-build`, BUILDER, "Build TICKET.md. Skip the full test."),
		"the builder stopped",
	);
	if (!(await here("log", "--oneline", `${start}..HEAD`))) throw new Problem("the builder has no commit");

	await report(number, { review: `${number}-review` });
	await attempt(
		agent(tree, number, `${number}-review`, REVIEWER, `Review TICKET.md, the commits in ${start}..HEAD. Fix what is wrong. Run the full test.`),
		"the reviewer stopped",
	);
	if (await here("status", "--porcelain")) throw new Problem("there are changes without a commit");
	await attempt(command("devenv", ["test"], tree), "the tests fail");

	const signers = await here("log", "--format=%G? %GS", `${start}..HEAD`);
	if (signers.split("\n").some((signer) => signer !== `G ${project.email}`)) throw new Problem("a commit has the wrong signature");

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
		const done = await tidy();
		if (done.length) tell(`Merged by the user and cleaned up: ${done.map((number) => `#${number}`).join(", ")}`);
		open = open.filter((_, index) => states[index] === "OPEN");
	}
}

const branches: string[] = [];
let busy = 0;
try {
	await checkAccount();
	await git("fetch", "-q", "--prune", "origin");
	let base = "main";
	for (busy of process.argv.slice(2).map(Number)) {
		base = await build(await readTicket(busy), base);
		branches.push(base);
	}
	tell(`Ready to review: ${process.argv.slice(2).map((number) => `#${number}`).join(", ")}`);
} catch (error) {
	const problem = error instanceof Problem ? error.message : "an unexpected problem, see the log";
	console.error(error);
	if (busy) await report(busy, { problem }).catch(console.error);
	tell(`Stopped at #${busy}: ${problem}`);
}
await waitForMerges(branches);
