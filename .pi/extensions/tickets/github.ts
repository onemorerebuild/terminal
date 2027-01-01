import { execFile, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { promisify } from "node:util";
import { approvalText, asSaid, BEING_BUILT, type Comment, columnId, type Delivery, type Filled, type Finding, folderName, hasText, type News, orderChanges, section, type Status, type Ticket, ticketFile } from "./rules.ts";
import { type Board, columnNow, moveAgain, moveOrLater, type Refused } from "./columns.ts";
import { ticketTemplate } from "./templates.ts";
import { type Step, tellStep } from "./steps.ts";
import type { Loop } from "./loop.ts";
import { eventOfCi, type Run, type Waiting } from "./ci.ts";
import type { Written } from "./comments.ts";
import type { Bug } from "./unreliable.ts";
import type { Running, TimedStep } from "./standstill.ts";

/** The only place that says who the agents are on GitHub. */
export const project = {
	owner: "onemorerebuild",
	repo: "terminal",
	board: 1,
	agent: "AfterTheLastRebuild",
	email: "after@thelastrebuild.net",
	reviewer: "AfterTheLastRebuild",
};
const REPO = `${project.owner}/${project.repo}`;

export const root = path.resolve(import.meta.dirname, "../../..");
export const trees = path.join(os.homedir(), ".worktrees", project.repo);
export const logs = path.join(trees, "logs");
export const signal = path.join(logs, "signal");
export const progressLog = path.join(logs, "progress.jsonl");
export const queueFile = path.join(logs, "queue.json");
/** Holds the process that changes Ideas and Backlog, the keeper or the refiner with a comment. */
export const keepLock = path.join(logs, "keeping");
/** Holds the process that is refining, a round or a comment. */
export const refineLock = path.join(logs, "refining");
export const commentsFile = path.join(logs, "comments.json");
/** Holds the process that sorts the comments of the user. */
export const sortLock = path.join(logs, "sorting");
/** Holds the process that is building. */
export const lock = path.join(logs, "building");
/** Holds the process that is moving a ticket. */
const boardLock = path.join(logs, "moving");
/** Holds the process that gets branches from GitHub or sends them. */
const originLock = path.join(logs, "fetching");
/** Holds the process that brings dev to main. */
export const toMainLock = path.join(logs, "bringing");
/** Holds the process that looks for what stands still. */
export const watchLock = path.join(logs, "watching");
/** What the user said about each message, written when it is finished. */
export const saidLog = path.join(logs, "queue.log");

export const tell = (kind: News["kind"], text: string, tickets: number[] = [], comment?: string) => fs.appendFileSync(signal, `${JSON.stringify({ kind, text, tickets, comment })}\n`);

const run = promisify(execFile);

export async function command(program: string, args: string[], cwd = root, input?: string): Promise<string> {
	const running = run(program, args, { cwd, maxBuffer: 64 * 1024 * 1024 });
	// A program can stop before it read everything, how it ended says enough.
	running.child.stdin?.on("error", () => {});
	running.child.stdin?.end(input);
	return (await running).stdout.trim();
}
/** For a program that takes long. It is stopped with everything it started when it takes too long. */
export function longCommand(program: string, args: string[], cwd: string, log: string, minutes: number): Promise<void> {
	const output = fs.openSync(log, "w");
	const child = spawn(program, args, { cwd, detached: true, stdio: ["ignore", output, output] });
	fs.closeSync(output);
	const stop = setTimeout(() => process.kill(-child.pid!, "SIGKILL"), minutes * 60_000);
	return new Promise((resolve, reject) => {
		child.on("error", reject);
		child.on("exit", (code) => {
			clearTimeout(stop);
			if (code === 0) resolve();
			else reject(new Error(`${program} stopped with ${code}, see ${path.basename(log)}`));
		});
	});
}

export function isAlive(pid: number): boolean {
	try {
		return process.kill(pid, 0);
	} catch {
		return false;
	}
}

function holderOf(file: string): number | undefined {
	try {
		return Number(fs.readFileSync(file, "utf8"));
	} catch {
		// It can be given free at any moment.
		return undefined;
	}
}

export function isTaken(file: string): boolean {
	const holder = holderOf(file);
	return holder !== undefined && isAlive(holder);
}

/** Only one process that is alive can have the file. What a dead one left is only removed, the next try can take it. */
export function take(file: string): boolean {
	const holder = holderOf(file);
	if (holder !== undefined) {
		if (!isAlive(holder)) fs.rmSync(file, { force: true });
		return false;
	}
	try {
		fs.writeFileSync(file, String(process.pid), { flag: "wx" });
		return true;
	} catch {
		return false;
	}
}

/** Waits until no other process has the file. */
async function holding<T>(file: string, work: () => Promise<T>): Promise<T> {
	fs.mkdirSync(logs, { recursive: true });
	while (!take(file)) await new Promise((done) => setTimeout(done, 100));
	try {
		return await work();
	} finally {
		fs.rmSync(file);
	}
}

const gh = (...args: string[]) => command("gh", args);
export const git = (...args: string[]) => command("git", args);

/** Git refuses to get a branch that another process gets or sends at the same time. */
export const withOrigin = <T>(work: () => Promise<T>) => holding(originLock, work);
export const fetchOrigin = () => withOrigin(() => git("fetch", "-q", "--prune", "origin"));

async function query(text: string, values: Record<string, string | number> = {}): Promise<any> {
	const fields = Object.entries(values).flatMap(([name, value]) => [
		typeof value === "number" ? "-F" : "-f",
		`${name}=${value}`,
	]);
	return JSON.parse(await gh("api", "graphql", "-f", `query=${text}`, ...fields)).data;
}

const PAGE = "pageInfo { hasNextPage endCursor }";

/** GitHub gives at most 100 at a time. The query takes `$after` and asks for `PAGE`. */
async function allPages(text: string, connectionOf: (data: any) => any): Promise<any[]> {
	const nodes: any[] = [];
	let after: string | undefined;
	do {
		const { nodes: page, pageInfo } = connectionOf(await query(text, after ? { after } : {}));
		nodes.push(...page);
		after = pageInfo.hasNextPage ? pageInfo.endCursor : undefined;
	} while (after);
	return nodes;
}

const openIssues = (fields: string) =>
	allPages(
		`query($after: String) { repository(owner: "${project.owner}", name: "${project.repo}") { issues(states: OPEN, first: 100, after: $after, orderBy: { field: CREATED_AT, direction: ASC }) {
			${PAGE} nodes { ${fields} } } } }`,
		(data) => data.repository.issues,
	);

/** The cards of open issues. `search` narrows them down, `order` is how they come. */
const openCards = (search: string, order = "") =>
	allPages(
		`query($after: String) { organization(login: "${project.owner}") { projectV2(number: ${project.board}) {
			items(first: 100, after: $after, query: "${search} is:open"${order}) { ${PAGE} nodes { id content { ... on Issue { number } } } } } } }`,
		(data) => data.organization.projectV2.items,
	);

export async function checkAccount(): Promise<void> {
	const login = await gh("api", "user", "--jq", ".login");
	const email = await git("config", "user.email");
	if (login !== project.agent || email !== project.email)
		throw new Error(`Wrong account: GitHub is ${login}, git is ${email}.`);
}

const STATUS = `projectItems(first: 5) { nodes { id project { number } fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name } } } }`;
const card = (issue: any) => issue.projectItems.nodes.find((item: any) => item.project.number === project.board);
const columnOnBoard = (issue: any): string => card(issue)?.fieldValueByName?.name ?? "-";
const columnOf = (number: number, issue: any) => columnNow(columnOnBoard(issue), progressOf(number).refused);

const BLOCKERS = "blockedBy(first: 50) { nodes { number state } }";
const FEATURE = `parent { number title ${BLOCKERS} } subIssues { totalCount }`;
const openBlockers = (issue: any): number[] =>
	issue.blockedBy.nodes.filter((other: any) => other.state === "OPEN").map((other: any) => other.number);
const featureOf = (issue: any) => ({
	feature: issue.parent?.number,
	featureTitle: issue.parent?.title,
	featureBlockers: issue.parent ? openBlockers(issue.parent) : [],
	isFeature: issue.subIssues.totalCount > 0,
});

const DIFFICULTY_LABEL = "difficulty: ";
const LABEL_NAMES = "labels(first: 20) { nodes { name } }";

/** The difficulty is a label too, beside the one that says which part it is. */
function labelsOf(issue: any): { label: string; difficulty?: string } {
	const names: string[] = issue.labels.nodes.map((label: any) => label.name);
	return {
		label: names.find((name) => !name.startsWith(DIFFICULTY_LABEL)) ?? "-",
		difficulty: names.find((name) => name.startsWith(DIFFICULTY_LABEL))?.slice(DIFFICULTY_LABEL.length),
	};
}

export async function runOf({ commit, branch }: Waiting): Promise<Run | undefined> {
	const of = ["--workflow", "test.yml", "--event", eventOfCi(branch), "--branch", branch, "--commit", commit];
	return JSON.parse(await gh("run", "list", "-R", REPO, ...of, "--limit", "1", "--json", "databaseId,status,conclusion,attempt"))[0];
}

export const logOfRun = (run: number) => gh("run", "view", String(run), "-R", REPO, "--log-failed");

export const runAgain = (run: number) => gh("run", "rerun", String(run), "-R", REPO);

export async function openTickets(): Promise<(Ticket & { body: string })[]> {
	const issues = await openIssues(`number title body author { login } ${LABEL_NAMES} issueType { name } ${BLOCKERS} ${FEATURE} ${STATUS}`);
	return issues.map((issue: any) => ({
		number: issue.number,
		title: issue.title,
		body: issue.body,
		author: issue.author?.login ?? "unknown",
		...labelsOf(issue),
		hasText: hasText(ticketTemplate(issue.issueType?.name), issue.body),
		type: issue.issueType?.name ?? "-",
		blockers: openBlockers(issue),
		...featureOf(issue),
		...checkingStateOf(issue.number, columnOf(issue.number, issue)),
		feel: !!section(issue.body, "Feel first"),
		...deliveryStateOf(issue.number, issue.parent?.number),
	}));
}

/** Only our own, someone from outside can write the name of a test in a bug too. */
export async function openBugs(): Promise<Bug[]> {
	const issues = await openIssues("number title body author { login } issueType { name }");
	return issues.filter((issue: any) => issue.issueType?.name === "Bug" && issue.author?.login === project.agent);
}

function checkingStateOf(number: number, status: string) {
	const { inDev, ci, problem } = progressOf(number);
	const isChecking = status === "Checking";
	return { status, built: !!inDev && (isChecking || status === "Review"), atCi: isChecking && !!ci && !problem };
}

function deliveryStateOf(number: number, feature: number | undefined) {
	const { holds, deliver, problem } = feature ? progressOf(feature) : ({} as Progress);
	return { holds: !!holds?.includes(number), asked: !!deliver, featureStopped: !!problem };
}

/** What is in Next, or approved and not merged, in the order of the board. */
export async function waitingTickets(): Promise<Ticket[]> {
	const cards = await openCards(`status:Next,Approved,${BEING_BUILT.join(",")}`, ", orderBy: { field: POSITION, direction: ASC }");
	const numbers: number[] = cards.map((item: any) => item.content?.number);
	if (!numbers.length) return [];
	const tickets = await openTickets();
	return numbers.flatMap((number) => tickets.filter((ticket) => ticket.number === number));
}

export type FullTicket = { number: number; title: string; body: string; type: string; author: string; difficulty?: string; status: string; label: string; blockers: number[]; feature?: number; featureTitle?: string; featureBlockers: number[]; isFeature: boolean; comments: Comment[] };

export async function readTicket(number: number): Promise<FullTicket> {
	const data = await query(
		`query($number: Int!) { repository(owner: "${project.owner}", name: "${project.repo}") { issue(number: $number) {
			title body author { login } issueType { name } comments(last: 100) { nodes { author { login } body createdAt } }
			${LABEL_NAMES}
			${BLOCKERS} ${FEATURE} ${STATUS} } } }`,
		{ number },
	);
	const issue = data.repository.issue;
	return {
		number,
		title: issue.title,
		body: issue.body,
		type: issue.issueType?.name ?? "-",
		author: issue.author?.login ?? "unknown",
		...labelsOf(issue),
		status: columnOf(number, issue),
		blockers: openBlockers(issue),
		...featureOf(issue),
		comments: issue.comments.nodes.map(({ author, body, createdAt }: any) => ({ author: author?.login ?? "unknown", body, createdAt })),
	};
}

const linkOf = (number: number) => `https://github.com/${REPO}/issues/${number}`;

/** The message that asks the user to approve these tickets. */
export async function askApproval(heading: string, numbers: number[]): Promise<string> {
	const tickets = await Promise.all(numbers.map(async (number) => ({ ...(await readTicket(number)), link: linkOf(number) })));
	return approvalText(heading, tickets);
}

export const branchOf = (ticket: FullTicket) => `ticket/${folderName(ticket.number, ticket.title)}`;
export const treeOf = (ticket: FullTicket) => path.join(trees, folderName(ticket.number, ticket.title));

export async function makeWorktree(ticket: FullTicket, base: string): Promise<string> {
	const tree = treeOf(ticket);
	// After a problem the work goes on where it stopped.
	if (!fs.existsSync(tree)) await git("worktree", "add", "-q", tree, "-b", branchOf(ticket), base);
	fs.writeFileSync(path.join(tree, "TICKET.md"), ticketFile(ticket));
	return tree;
}

async function putInColumn(number: number, status: Status): Promise<void> {
	const url = linkOf(number);
	const board = [String(project.board), "--owner", project.owner, "--format", "json"];
	const item = await gh("project", "item-add", ...board, "--url", url, "--jq", ".id");
	// `gh` can only list all fields, which costs 101 of the 5000 points for an hour.
	const data = await query(
		`{ organization(login: "${project.owner}") { projectV2(number: ${project.board}) {
			id field(name: "Status") { ... on ProjectV2SingleSelectField { id options { id name } } } } } }`,
	);
	const { id, field } = data.organization.projectV2;
	await gh(
		...["project", "item-edit", "--id", item, "--project-id", id],
		...["--field-id", field.id, "--single-select-option-id", columnId(field.options, status)],
	);
}

async function columnOnBoardOf(number: number): Promise<string> {
	const data = await query(
		`query($number: Int!) { repository(owner: "${project.owner}", name: "${project.repo}") { issue(number: $number) { ${STATUS} } } }`,
		{ number },
	);
	return columnOnBoard(data.repository.issue);
}

const board: Board = {
	columnOf: columnOnBoardOf,
	put: putInColumn,
	refusedOf: (number) => progressOf(number).refused,
	save: (number, refused) => saveProgress(number, { refused }),
};

/** An older move must not end after a newer one, also not one of another process. */
const aloneOnBoard = (work: () => Promise<void>) => holding(boardLock, work);

export const move = (number: number, to: Status) => aloneOnBoard(() => moveOrLater(board, number, to));

/** A feature keeps its column until the user approves it, also when tickets under it are built. */
export const moveFeature = (number: number, to: Status, from = BEING_BUILT) => aloneOnBoard(() => moveOrLater(board, number, to, from));

/** Makes the columns right that GitHub refused before, and throws what is still wrong. */
export async function moveRefused(): Promise<void> {
	const problems: string[] = [];
	for (const number of withProgress().filter(board.refusedOf))
		await aloneOnBoard(() => moveAgain(board, number)).catch((error) => problems.push(`#${number} is not moved: ${error.message}`));
	if (problems.length) throw new Error(problems.join(" "));
}

export async function newTicket(title: string, type: string, text: string, column: Status): Promise<number> {
	const url = await gh("issue", "create", "-R", REPO, "--title", title, "--body", text, "--type", type);
	const number = Number(url.split("/").pop());
	await move(number, column);
	return number;
}

export async function newBug(title: string, text: string, label: string, foundIn: number): Promise<number> {
	const body = `${text}\n\nFound in #${foundIn}.`;
	const url = await gh("issue", "create", "-R", REPO, "--title", title, "--body", body, "--type", "Bug", "--label", label);
	const number = Number(url.split("/").pop());
	await move(number, "Ideas");
	return number;
}

export const closeAsDone = (number: number) => gh("issue", "close", String(number), "-R", REPO, "--reason", "completed");

export async function closeAsSame(number: number, sameAs: number, profile: string): Promise<void> {
	const comment = asSaid(profile, `The same as #${sameAs}, everything that was asked is there.`);
	await gh("issue", "close", String(number), "-R", REPO, "--reason", "not planned", "--comment", comment);
}

/** Also the closed ones, GitHub refuses to add those again. */
async function allBlockers(number: number): Promise<number[]> {
	const data = await query(
		`query($number: Int!) { repository(owner: "${project.owner}", name: "${project.repo}") { issue(number: $number) { ${BLOCKERS} } } }`,
		{ number },
	);
	return data.repository.issue.blockedBy.nodes.map((other: any) => other.number);
}

async function idOf(number: number): Promise<{ id: string; parent: { id: string; number: number } | null }> {
	const data = await query(
		`query($number: Int!) { repository(owner: "${project.owner}", name: "${project.repo}") { issue(number: $number) { id parent { id number } } } }`,
		{ number },
	);
	return data.repository.issue;
}

/** Puts a ticket under a feature, or takes it out of its feature. */
export async function putUnder(number: number, feature: number | undefined): Promise<void> {
	const { id, parent } = await idOf(number);
	if (parent?.number === feature) return;
	if (feature === undefined) {
		await query(
			`mutation($feature: ID!, $ticket: ID!) { removeSubIssue(input: { issueId: $feature, subIssueId: $ticket }) { issue { number } } }`,
			{ feature: parent!.id, ticket: id },
		);
	} else {
		await query(
			`mutation($feature: ID!, $ticket: ID!) { addSubIssue(input: { issueId: $feature, subIssueId: $ticket, replaceParent: true }) { issue { number } } }`,
			{ feature: (await idOf(feature)).id, ticket: id },
		);
	}
}

export async function setDifficulty(number: number, difficulty: string): Promise<void> {
	const wanted = `${DIFFICULTY_LABEL}${difficulty}`;
	const names: string[] = JSON.parse(await gh("issue", "view", String(number), "-R", REPO, "--json", "labels")).labels.map((label: any) => label.name);
	const old = names.filter((name) => name.startsWith(DIFFICULTY_LABEL) && name !== wanted);
	// It fails when the label is there already.
	await gh("label", "create", wanted, "-R", REPO).catch(() => {});
	await gh("issue", "edit", String(number), "-R", REPO, "--add-label", wanted, ...old.flatMap((name) => ["--remove-label", name]));
}

export async function writeBody(number: number, body: string): Promise<void> {
	await gh("issue", "edit", String(number), "-R", REPO, "--body", body);
}

export async function setWaits(number: number, waitsFor: number[]): Promise<void> {
	const changes = blockerArgs(await allBlockers(number), waitsFor);
	if (changes.length) await gh("issue", "edit", String(number), "-R", REPO, ...changes);
}

function blockerArgs(now: number[], waitsFor: number[]): string[] {
	const { added, removed } = orderChanges(now, waitsFor);
	return [
		...added.flatMap((other) => ["--add-blocked-by", String(other)]),
		...removed.flatMap((other) => ["--remove-blocked-by", String(other)]),
	];
}

/** The milestone is the first one that is still open. */
const firstMilestone = (field: string) => gh("api", `repos/${REPO}/milestones`, "--jq", `.[0] | ${field}`);

export const nextMilestone = () => firstMilestone(`"\\(.title): \\(.description)"`);

/** From the top of their column, in this order. */
export async function placeInColumn(numbers: number[]): Promise<void> {
	const { organization } = await query(`{ organization(login: "${project.owner}") { projectV2(number: ${project.board}) { id } } }`);
	const { id } = organization.projectV2;
	const cards = await openCards("");
	let above: string | undefined;
	for (const number of numbers) {
		const item: string | undefined = cards.find((node: any) => node.content?.number === number)?.id;
		if (!item) throw new Error(`#${number} is not on the board.`);
		await query(
			`mutation($project: ID!, $item: ID!, $above: ID) { updateProjectV2ItemPosition(input: { projectId: $project, itemId: $item, afterId: $above }) { clientMutationId } }`,
			{ project: id, item, ...(above && { above }) },
		);
		above = item;
	}
}

/** Puts what an agent says in the conversation under a ticket. */
export async function say(number: number, profile: string, text: string): Promise<void> {
	await gh("api", `repos/${REPO}/issues/${number}/comments`, "-f", `body=${asSaid(profile, text)}`);
}

export async function sendBack(number: number, profile: string, reason: string): Promise<void> {
	await say(number, profile, `Back to the refiner: ${reason}`);
	await move(number, "Next");
}

/** One question for all tickets, also what was changed since then. It does not count for the limit of the board. */
export async function writtenSince(since: string): Promise<Written[]> {
	const fields = `{ id, number: (.issue_url | split("/") | last | tonumber), author: (.user.login // "unknown"), body, createdAt: .created_at, hasEyes: (.reactions.eyes > 0) }`;
	const lines = await gh("api", `repos/${REPO}/issues/comments?since=${since}&per_page=100`, "--paginate", "--jq", `.[] | ${fields} | tojson`);
	return lines.split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

/** Gives false when the user removed the comment. */
export const giveEyes = (comment: number): Promise<boolean> =>
	gh("api", `repos/${REPO}/issues/comments/${comment}/reactions`, "-f", "content=eyes").then(
		() => true,
		(error) => {
			if (/HTTP 404/.test(error.message)) return false;
			throw error;
		},
	);

export async function writeTicket(number: number, body: string, label: string, difficulty: string, waitsFor: number[], partOf: number | undefined): Promise<void> {
	const changes = blockerArgs(await allBlockers(number), waitsFor);
	const milestone = await firstMilestone(".title");
	await gh(
		...["issue", "edit", String(number), "-R", REPO, "--body", body, "--add-label", label, "--milestone", milestone],
		...changes,
	);
	await setDifficulty(number, difficulty);
	await putUnder(number, partOf);
	await move(number, "Refined");
}

/** `inDev` is the commit that put the ticket in `dev`, until that is on `main`. */
export type Progress = { told?: string[]; branch?: string; build?: string; review?: string; inDev?: string; problem?: string; last?: string; said?: string; result?: Filled[]; found?: Finding[]; question?: string; loop?: Loop; ci?: Waiting; deliver?: boolean; holds?: number[]; delivery?: Delivery; refused?: Refused; running?: Running };

const progressFile = (number: number) => path.join(logs, `${number}.json`);

export const progressOf = (number: number): Progress => {
	const file = progressFile(number);
	return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
};

/** The numbers of everything that the scripts worked on. */
export const withProgress = () => fs.readdirSync(logs).filter((name) => /^\d+\.json$/.test(name)).map((name) => Number.parseInt(name));

export const startStep = (number: number, step: TimedStep) => saveProgress(number, { running: { step, since: Date.now(), pid: process.pid } });

export const sessions = ({ build, review }: Progress) => [build, review].filter(Boolean).map((name) => `\`${name}\``).join(" and ");

export function saveProgress(number: number, news: Progress): void {
	fs.mkdirSync(logs, { recursive: true });
	fs.writeFileSync(progressFile(number), JSON.stringify({ ...progressOf(number), ...news }));
}

export async function addComment(number: number, step: Step, once?: string, save = saveProgress): Promise<void> {
	const post = (body: string) => gh("api", `repos/${REPO}/issues/${number}/comments`, "-f", `body=${body}`);
	const told = await tellStep(step, progressOf(number).told ?? [], post, once);
	save(number, { told });
}

/** The monitor takes the time of the file as the last change of the ticket, after which the user has to be told again. */
function saveWithoutChange(number: number, news: Progress): void {
	const before = fs.statSync(progressFile(number), { throwIfNoEntry: false })?.mtime ?? new Date(0);
	saveProgress(number, news);
	fs.utimesSync(progressFile(number), before, before);
}

/** Why a ticket waits for another, written under it once. */
export const addReason = (number: number, step: Step, once: string) => addComment(number, step, once, saveWithoutChange);

/** A pull request that went back to its builder is still open, then only its text is new. */
export async function openPullRequest(title: string, branch: string, body: string): Promise<string> {
	const open = await pullRequestOf(branch);
	if (open?.state === "OPEN") {
		await gh("pr", "edit", open.url, "--body", body);
		return open.url;
	}
	// GitHub does not let someone review their own pull request.
	const ask = project.agent === project.reviewer ? "--assignee" : "--reviewer";
	return gh(
		...["pr", "create", "-R", REPO, "--head", branch, "--base", "main"],
		...["--title", title, "--body", body, ask, project.reviewer],
	);
}

type PullRequest = { number: number; url: string; state: string; headRefOid: string };

export async function pullRequestOf(branch: string): Promise<PullRequest | undefined> {
	const found = JSON.parse(
		await gh("pr", "list", "-R", REPO, "--head", branch, "--state", "all", "--json", "number,url,state,headRefOid"),
	);
	return found[0];
}

const LOOKS_FOR_MERGEABLE = 30;
const LOOK_FOR_MERGEABLE = 2_000;

/** GitHub works this out after it is asked, until then it does not know. */
export async function collidesWithMain(link: string): Promise<boolean> {
	for (let look = 0; look < LOOKS_FOR_MERGEABLE; look++) {
		const { mergeable } = JSON.parse(await gh("pr", "view", link, "--json", "mergeable"));
		if (mergeable !== "UNKNOWN") return mergeable === "CONFLICTING";
		await new Promise((done) => setTimeout(done, LOOK_FOR_MERGEABLE));
	}
	throw new Error(`GitHub does not say if ${link} can be merged.`);
}

export const isIn = (commit: string, branch: string) =>
	git("merge-base", "--is-ancestor", commit, branch).then(
		() => true,
		() => false,
	);
export const isOnMain = (commit: string) => isIn(commit, "origin/main");

/** After the merge the tickets of the pull request of a feature are done, and the feature when nothing is left. */
export async function tidyFeature(folder: string): Promise<number[]> {
	const number = Number(folder.match(/^feature-(\d+)-/)![1]);
	const { delivery } = progressOf(number);
	if (!delivery) return [];
	const branch = folder.replace("-", "/");
	const request = await pullRequestOf(branch);
	if (request?.state !== "MERGED" || !(await isOnMain(request.headRefOid))) return [];
	const done = [...delivery.tickets, ...(delivery.closesFeature ? [number] : [])];
	for (const ticket of done) await move(ticket, "Done");
	if (!delivery.closesFeature) await moveFeature(number, "Building", ["Review"]);
	saveProgress(number, { delivery: undefined });
	if (delivery.closesFeature && request.headRefOid === (await git("rev-parse", branch))) {
		await git("worktree", "remove", path.join(trees, folder));
		await git("branch", "-D", branch);
	}
	return done;
}

const featureFolders = () => (fs.existsSync(trees) ? fs.readdirSync(trees).filter((name) => /^feature-\d+-/.test(name)) : []);

/** Removes what the user has merged into main, and only that. Gives the numbers of the tickets. */
export async function tidy(): Promise<number[]> {
	const merged: number[] = [];
	// The main folder stays as it is while tickets are built.
	if (isTaken(lock)) return merged;
	const folders = fs.existsSync(trees) ? fs.readdirSync(trees).filter((name) => /^\d+-/.test(name)) : [];
	const features = featureFolders();
	if (folders.length || features.length) await fetchOrigin();
	for (const folder of features) merged.push(...(await tidyFeature(folder)));
	for (const folder of folders) {
		const branch = `ticket/${folder}`;
		const request = await pullRequestOf(branch);
		if (request?.state !== "MERGED" || request.headRefOid !== (await git("rev-parse", branch))) continue;
		if (!(await isOnMain(request.headRefOid))) continue;
		const number = Number.parseInt(folder);
		await move(number, "Done");
		await git("worktree", "remove", path.join(trees, folder));
		await git("branch", "-D", branch);
		merged.push(number);
	}
	if (merged.length && (await git("branch", "--show-current")) === "main") await git("merge", "--ff-only", "origin/main");
	return merged;
}
