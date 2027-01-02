import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { project } from "../.pi/extensions/tickets/github.ts";
import { asSaid, type Comment, isFromUser } from "../.pi/extensions/tickets/rules.ts";
import { ticketTemplate } from "../.pi/extensions/tickets/templates.ts";
import { comment, type GitHub, look } from "./board.ts";

const COLUMNS = ["Approved", "Engine"];
const AT = "2027-01-02T10:00:00Z";

const BODY = ticketTemplate("Task").parts.filter((part) => part.neverNone).map(({ name }) => `## ${name}\n\nIt.`).join("\n\n");

/** A ticket as GitHub gives it. */
const issue = (number: number) => ({ number, title: `Ticket ${number}`, body: BODY, author: { login: project.agent }, issueType: { name: "Task" }, labels: { nodes: [{ name: "tools" }, { name: "difficulty: Light" }] }, subIssues: { totalCount: 0 }, blockedBy: { nodes: [] }, parent: null, projectItems: { nodes: [] }, comments: { nodes: [] } });

const status = (name: string, updatedAt = AT) => ({ name, updatedAt });

type Placed = ReturnType<typeof issue> & { column: string };

const open = (number: number, other: Partial<Placed> = {}): Placed => ({ ...issue(number), column: "Engine", ...other });

/** GitHub with these tickets, in the order of the board. It keeps what is said. */
function playGitHub(tickets: Placed[], since: Record<number, string> = {}) {
	const comments: Record<number, Comment[]> = {};
	const asked: Record<string, string>[] = [];
	const write = (number: number, author: string, body: string) => (comments[number] ??= []).push({ author, body, createdAt: AT });
	const github: GitHub = {
		query: async (text, values) => {
			asked.push(values);
			const nodes = tickets.filter((ticket) => ticket.column === "Engine").map(({ column, comments: _, ...content }) => ({
				fieldValueByName: status("Engine", since[content.number]),
				content: { ...content, comments: { nodes: (comments[content.number] ?? []).map(({ author, ...rest }) => ({ author: { login: author }, ...rest })) } },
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
	return { github, comments, asked, write };
}

test("one look gives the tickets of the column in the order of the board, with their time", async () => {
	const board = playGitHub([open(5), open(3), open(4, { column: "Approved" })], { 3: "2027-01-02T10:01:00Z" });
	const { inColumn, known } = await look("Engine", [9, 8], board.github);
	assert.deepEqual(inColumn, [
		{ number: 5, since: AT, ticket: { number: 5, title: "Ticket 5", text: BODY, type: "Task", label: "tools", difficulty: "Light" } },
		{ number: 3, since: "2027-01-02T10:01:00Z", ticket: { number: 3, title: "Ticket 3", text: BODY, type: "Task", label: "tools", difficulty: "Light" } },
	]);
	assert.deepEqual(known, [{ number: 9, column: "Done", closed: true }, { number: 8, column: "-", closed: false }]);
	assert.equal(board.asked[0].filter, 'status:"Engine" is:open');
});

test("a column that is not on the board gives a message", async () => {
	await assert.rejects(look("Motor", [], playGitHub([]).github), /The board has no column Motor\./);
});

test("why a ticket is not built is said under it once, also after a restart", async () => {
	const board = playGitHub([open(1, { author: { login: "someone" } }), open(2, { subIssues: { totalCount: 1 } }), open(3, { body: "" }), open(4, { labels: { nodes: [{ name: "tools" }] } })]);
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

test("one look asks GitHub at most two questions, also with more than 100 open tickets", async (context) => {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), "board-"));
	const calls = path.join(folder, "calls");
	const before = process.env.PATH;
	context.after(() => {
		process.env.PATH = before;
		fs.rmSync(folder, { recursive: true });
	});
	// A `gh` that has 150 open tickets, one of them in the column, and notes every call.
	const card = { fieldValueByName: status("Engine"), content: issue(150) };
	fs.writeFileSync(path.join(folder, "gh"), `#!${process.execPath}
const fs = require("node:fs");
fs.appendFileSync(${JSON.stringify(calls)}, "call\\n");
const args = process.argv.join(" ");
const all = Array.from({ length: 150 }, (_, index) => ({ ...${JSON.stringify(issue(0))}, number: index + 1 }));
const from = args.includes("after=100") ? 100 : 0;
const page = (nodes, hasNextPage) => ({ nodes, pageInfo: { hasNextPage, endCursor: "100" } });
const data = args.includes("issues(states")
	? { repository: { issues: page(all.slice(from, from + 100), from === 0) } }
	: { organization: { projectV2: { field: { options: [{ name: "Engine" }] }, items: page([${JSON.stringify(card)}], false) } } };
console.log(JSON.stringify({ data }));
`, { mode: 0o755 });
	process.env.PATH = `${folder}${path.delimiter}${before}`;
	const { inColumn } = await look("Engine", []);
	assert.deepEqual(inColumn.map(({ number }) => number), [150]);
	const asked = fs.readFileSync(calls, "utf8").trim().split("\n").length;
	assert.ok(asked <= 2, `${asked} questions`);
});
