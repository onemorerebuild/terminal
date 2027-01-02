// What the engine reads from the board, and what it writes under its tickets.
import { command, LABEL_NAMES, labelsOf, project, readTicket, say } from "../.pi/extensions/tickets/github.ts";
import { asSaid, columnId, type Comment, hasText, whyNotBuilt } from "../.pi/extensions/tickets/rules.ts";
import { ticketTemplate } from "../.pi/extensions/tickets/templates.ts";
import type { Ticket } from "./agreement.ts";

const PROFILE = "engine";

/** Everything that goes to GitHub. */
export type GitHub = {
	query: (text: string, values: Record<string, string>) => Promise<any>;
	comments: (number: number) => Promise<Comment[]>;
	say: (number: number, text: string) => Promise<void>;
};

/** What a program said says more than that it failed. */
export const reasonOf = (error: unknown) => (error as { stderr?: string }).stderr?.trim() || (error as Error).message;

const isGoneTicket = ({ type, path }: any) => type === "NOT_FOUND" && /^repository\.t\d+$/.test(path?.join("."));

/** `gh` fails when a ticket that was asked for is gone, and still gives all the rest. */
function answerWithoutGoneTickets(error: { stdout?: string }): string {
	const { errors } = error.stdout?.startsWith("{") ? JSON.parse(error.stdout) : { errors: undefined };
	if (!errors?.every(isGoneTicket)) throw error;
	return error.stdout!;
}

const github: GitHub = {
	query: async (text, values) => {
		const fields = Object.entries(values).flatMap(([name, value]) => ["-f", `${name}=${value}`]);
		return JSON.parse(await command("gh", ["api", "graphql", "-f", `query=${text}`, ...fields]).catch(answerWithoutGoneTickets)).data;
	},
	comments: async (number) => (await readTicket(number)).comments,
	say: (number, text) => say(number, PROFILE, text),
};

/** `since` is when it was put in the column. `refused` says why it can not be built. */
export type InColumn = { number: number; since: string } & ({ ticket: Ticket } | { refused: string });

/** `column` is `-` when it is not on the board. `deleted` says that GitHub does not have it. */
export type Known = { number: number } & ({ column: string; closed: boolean } | { deleted: true });

const STATUS = `fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name updatedAt } }`;

function boardQuery(known: number[]): string {
	const asked = known.map((number) => `t${number}: issue(number: ${number}) { state projectItems(first: 5) { nodes { project { number } ${STATUS} } } }`);
	const repository = asked.length ? `repository(owner: "${project.owner}", name: "${project.repo}") { ${asked.join(" ")} }` : "";
	return `query($filter: String!, $after: String) { organization(login: "${project.owner}") { projectV2(number: ${project.board}) {
		field(name: "Status") { ... on ProjectV2SingleSelectField { options { id name } } }
		items(first: 100, after: $after, query: $filter, orderBy: { field: POSITION, direction: ASC }) { pageInfo { hasNextPage endCursor }
			nodes { ${STATUS} content { ... on Issue { number title body author { login } issueType { name } ${LABEL_NAMES} subIssues { totalCount }
				comments(last: 100) { nodes { author { login } body createdAt } } } } } } } }
		${repository} }`;
}

/** The cards of the column in the order of the board, and the tickets that are asked for by number. */
async function readBoard(column: string, known: number[], { query }: GitHub) {
	const cards: any[] = [];
	let after: string | undefined;
	let data: any;
	do {
		data = await query(boardQuery(known), { filter: `status:"${column}" is:open`, ...(after && { after }) });
		const { field, items } = data.organization.projectV2;
		columnId(field.options, column);
		cards.push(...items.nodes);
		after = items.pageInfo.hasNextPage ? items.pageInfo.endCursor : undefined;
	} while (after);
	return { cards, repository: data.repository };
}

function knownTicket(number: number, issue: any): Known {
	if (!issue) return { number, deleted: true };
	const { state, projectItems } = issue;
	const card = projectItems.nodes.find((item: any) => item.project.number === project.board);
	return { number, column: card?.fieldValueByName?.name ?? "-", closed: state === "CLOSED" };
}

const isSaid = (comments: Comment[], text: string) => comments.some((comment) => comment.author === project.agent && comment.body === asSaid(PROFILE, text));

async function sayOnce(number: number, text: string, comments: Comment[], github: GitHub): Promise<void> {
	if (!isSaid(comments, text)) await github.say(number, text);
}

const commentsOf = ({ comments }: any): Comment[] => comments.nodes.map(({ author, body, createdAt }: any) => ({ author: author?.login ?? "unknown", body, createdAt }));

function whyRefused(issue: any): string | undefined {
	if (issue.subIssues.totalCount > 0) return "it is a feature, only the tickets under it are built";
	const { number, body, author, issueType } = issue;
	const written = { author: author?.login ?? "unknown", hasText: hasText(ticketTemplate(issueType?.name), body) };
	return whyNotBuilt({ number, status: "", ...written, ...labelsOf(issue) }, project.agent);
}

const ticketOf = (issue: any): Ticket => {
	const { label, difficulty } = labelsOf(issue);
	return { number: issue.number, title: issue.title, text: issue.body, type: issue.issueType?.name ?? "-", label, difficulty: difficulty! };
};

/** Says under the ticket why it is not built, and gives why. That it could not be said is part of why. */
async function sayRefused(number: number, why: string, comments: Comment[], github: GitHub): Promise<string> {
	try {
		await sayOnce(number, `Not built: ${why}.`, comments, github);
		return why;
	} catch (error) {
		console.error(`#${number}:`, error);
		return `${why}. The comment "Not built" failed. ${reasonOf(error)}`;
	}
}

/** A ticket that can not be built gets a comment with why. */
export async function look(column: string, known: number[], from = github): Promise<{ inColumn: InColumn[]; known: Known[] }> {
	const { cards, repository } = await readBoard(column, known, from);
	const inColumn: InColumn[] = [];
	for (const { content: issue, fieldValueByName } of cards) {
		// A card can also be a pull request or a draft.
		if (!issue?.number) continue;
		const placed = { number: issue.number, since: fieldValueByName.updatedAt };
		const refused = whyRefused(issue);
		inColumn.push(refused ? { ...placed, refused: await sayRefused(issue.number, refused, commentsOf(issue), from) } : { ...placed, ticket: ticketOf(issue) });
	}
	return { inColumn, known: known.map((number) => knownTicket(number, repository[`t${number}`])) };
}

/** Says it once about each try of a step. */
export async function comment(number: number, step: string, attempt: number, text: string, to = github): Promise<void> {
	const marked = `${text.trim()}\n\n<!-- try ${step}-${attempt} -->`;
	await sayOnce(number, marked, await to.comments(number), to);
}
