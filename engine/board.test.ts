import assert from "node:assert/strict";
import { test } from "node:test";
import { project } from "../.pi/extensions/tickets/github.ts";
import { asSaid, type Comment, isFromUser } from "../.pi/extensions/tickets/rules.ts";
import { comment, type GitHub, look, type Open } from "./board.ts";

const COLUMNS = ["Approved", "Engine"];
const AT = "2027-01-02T10:00:00Z";

const open = (number: number, other: Partial<Open> = {}): Open => ({ number, title: `Ticket ${number}`, body: "## Do\n\nIt.", type: "Task", label: "tools", difficulty: "Light", hasText: true, isFeature: false, author: project.agent, status: "Engine", blockers: [], ...other });

const status = (name: string, updatedAt = AT) => ({ name, updatedAt });

/** GitHub with these tickets, in the order of the board. It keeps what is said. */
function playGitHub(tickets: Open[], since: Record<number, string> = {}) {
	const comments: Record<number, Comment[]> = {};
	const asked: Record<string, string>[] = [];
	let questions = 0;
	const write = (number: number, author: string, body: string) => (comments[number] ??= []).push({ author, body, createdAt: AT });
	const github: GitHub = {
		tickets: async () => (questions++, tickets),
		query: async (text, values) => {
			questions++;
			asked.push(values);
			const nodes = tickets.filter((ticket) => ticket.status === "Engine").map(({ number }) => ({
				fieldValueByName: status("Engine", since[number]),
				content: { number, comments: { nodes: (comments[number] ?? []).map(({ author, ...rest }) => ({ author: { login: author }, ...rest })) } },
			}));
			const repository = Object.fromEntries([...text.matchAll(/t(\d+): issue/g)].map(([, number]) => [
				`t${number}`,
				{ state: number === "9" ? "CLOSED" : "OPEN", projectItems: { nodes: number === "8" ? [] : [{ project: { number: project.board }, fieldValueByName: status("Done") }] } },
			]));
			const field = { options: COLUMNS.map((name) => ({ id: name, name })) };
			return { organization: { projectV2: { field, items: { pageInfo: { hasNextPage: false }, nodes } } }, repository };
		},
		comments: async (number) => comments[number] ?? [],
		say: async (number, text) => void write(number, project.agent, asSaid("engine", text)),
	};
	return { github, comments, asked, write, questions: () => questions };
}

test("one look gives the tickets of the column in the order of the board, with their time", async () => {
	const board = playGitHub([open(5), open(3), open(4, { status: "Approved" })], { 3: "2027-01-02T10:01:00Z" });
	const { inColumn, known } = await look("Engine", [9, 8], board.github);
	assert.deepEqual(inColumn, [
		{ number: 5, since: AT, ticket: { number: 5, title: "Ticket 5", text: "## Do\n\nIt.", type: "Task", label: "tools", difficulty: "Light" } },
		{ number: 3, since: "2027-01-02T10:01:00Z", ticket: { number: 3, title: "Ticket 3", text: "## Do\n\nIt.", type: "Task", label: "tools", difficulty: "Light" } },
	]);
	assert.deepEqual(known, [{ number: 9, column: "Done", closed: true }, { number: 8, column: "-", closed: false }]);
	assert.equal(board.questions(), 2);
	assert.equal(board.asked[0].filter, 'status:"Engine" is:open');
});

test("a column that is not on the board gives a message", async () => {
	await assert.rejects(look("Motor", [], playGitHub([]).github), /The board has no column Motor\./);
});

test("why a ticket is not built is said under it once, also after a restart", async () => {
	const board = playGitHub([open(1, { author: "someone" }), open(2, { isFeature: true }), open(3, { hasText: false }), open(4, { difficulty: undefined })]);
	const { inColumn } = await look("Engine", [], board.github);
	await look("Engine", [], board.github);
	assert.equal(inColumn.filter((ticket) => "refused" in ticket).length, 4);
	const said = [1, 2, 3, 4].map((number) => board.comments[number].map(({ body }) => body));
	assert.deepEqual(said.map((bodies) => bodies.length), [1, 1, 1, 1]);
	for (const [index, why] of [/written by someone/, /is a feature/, /no text in its template/, /no difficulty/].entries()) assert.match(said[index][0], why);
});

test("the same comment is written once about a try, and again about a new one", async () => {
	const board = playGitHub([]);
	await comment(7, "build", 1, "CI is red.", board.github);
	await comment(7, "build", 1, "CI is red.", board.github);
	assert.equal(board.comments[7].length, 1);
	await comment(7, "build", 2, "CI is red.", board.github);
	await comment(7, "check", 1, "CI is red.", board.github);
	assert.equal(board.comments[7].length, 3);
	assert.equal(isFromUser(board.comments[7][0], project.agent), false);
});

test("someone else can not keep the engine quiet with the same words", async () => {
	const board = playGitHub([]);
	board.write(7, "someone", asSaid("engine", "CI is red.\n\n<!-- try build-1 -->"));
	await comment(7, "build", 1, "CI is red.", board.github);
	assert.equal(board.comments[7].length, 2);
});
