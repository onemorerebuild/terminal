// What the engine reads from the board, and what it writes under its tickets.
import { command, openTickets, project, readTicket, say } from "../.pi/extensions/tickets/github.ts";
import { asSaid, columnId, type Comment, type Ticket as OpenTicket, whyNotBuilt } from "../.pi/extensions/tickets/rules.ts";
import type { Ticket } from "./agreement.ts";

const PROFILE = "engine";

export type Open = OpenTicket & { body: string };

/** Everything that goes to GitHub. */
export type GitHub = {
	query: (text: string, values: Record<string, string>) => Promise<any>;
	tickets: () => Promise<Open[]>;
	comments: (number: number) => Promise<Comment[]>;
	say: (number: number, text: string) => Promise<void>;
};

const github: GitHub = {
	query: async (text, values) => {
		const fields = Object.entries(values).flatMap(([name, value]) => ["-f", `${name}=${value}`]);
		return JSON.parse(await command("gh", ["api", "graphql", "-f", `query=${text}`, ...fields])).data;
	},
	tickets: openTickets,
	comments: async (number) => (await readTicket(number)).comments,
	say: (number, text) => say(number, PROFILE, text),
};

/** `since` is when it was put in the column. `refused` says why it can not be built. */
export type InColumn = { number: number; since: string } & ({ ticket: Ticket } | { refused: string });

/** `column` is `-` when it is not on the board. */
export type Known = { number: number; column: string; closed: boolean };

const STATUS = `fieldValueByName(name: "Status") { ... on ProjectV2ItemFieldSingleSelectValue { name updatedAt } }`;

function boardQuery(known: number[]): string {
	const asked = known.map((number) => `t${number}: issue(number: ${number}) { state projectItems(first: 5) { nodes { project { number } ${STATUS} } } }`);
	const repository = asked.length ? `repository(owner: "${project.owner}", name: "${project.repo}") { ${asked.join(" ")} }` : "";
	return `query($filter: String!, $after: String) { organization(login: "${project.owner}") { projectV2(number: ${project.board}) {
		field(name: "Status") { ... on ProjectV2SingleSelectField { options { id name } } }
		items(first: 100, after: $after, query: $filter, orderBy: { field: POSITION, direction: ASC }) { pageInfo { hasNextPage endCursor }
			nodes { ${STATUS} content { ... on Issue { number comments(last: 100) { nodes { author { login } body createdAt } } } } } } } }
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

function knownTicket(number: number, { state, projectItems }: any): Known {
	const card = projectItems.nodes.find((item: any) => item.project.number === project.board);
	return { number, column: card?.fieldValueByName?.name ?? "-", closed: state === "CLOSED" };
}

const whyRefused = (ticket: Open) => (ticket.isFeature ? "it is a feature, only the tickets under it are built" : whyNotBuilt(ticket, project.agent));

const isSaid = (comments: Comment[], text: string) => comments.some((comment) => comment.author === project.agent && comment.body === asSaid(PROFILE, text));

async function sayOnce(number: number, text: string, comments: Comment[], github: GitHub): Promise<void> {
	if (!isSaid(comments, text)) await github.say(number, text);
}

const commentsOf = ({ comments }: any): Comment[] => comments.nodes.map(({ author, body, createdAt }: any) => ({ author: author?.login ?? "unknown", body, createdAt }));

/** A ticket that can not be built gets a comment with why. */
export async function look(column: string, known: number[], from = github): Promise<{ inColumn: InColumn[]; known: Known[] }> {
	const [tickets, { cards, repository }] = await Promise.all([from.tickets(), readBoard(column, known, from)]);
	const inColumn: InColumn[] = [];
	for (const { content, fieldValueByName } of cards) {
		// A card can be a pull request or a draft, and a ticket can be newer than the list.
		const open = tickets.find((ticket) => ticket.number === content?.number);
		if (!open) continue;
		const { number, title, body, type, label, difficulty } = open;
		const placed = { number, since: fieldValueByName.updatedAt };
		const refused = whyRefused(open);
		if (refused) await sayOnce(number, `Not built: ${refused}.`, commentsOf(content), from);
		inColumn.push(refused ? { ...placed, refused } : { ...placed, ticket: { number, title, text: body, type, label, difficulty: difficulty! } });
	}
	return { inColumn, known: known.map((number) => knownTicket(number, repository[`t${number}`])) };
}

/** Says it once about each try of a step. */
export async function comment(number: number, step: string, attempt: number, text: string, to = github): Promise<void> {
	const marked = `${text.trim()}\n\n<!-- try ${step}-${attempt} -->`;
	await sayOnce(number, marked, await to.comments(number), to);
}
