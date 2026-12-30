import assert from "node:assert/strict";
import { test } from "node:test";
import { columnId, explain, fill, folderName, forMainAgent, isForAgent, labelOf, line, list, mayStart, orderChanges, readNews, readTemplate, toBuild, toRefine, type Ticket, wrongBody, wrongFound, wrongNew, wrongOrder, wrongParts, wrongTitle, wrongToBuild, wrongToFinish, wrongUpdate } from "./rules.ts";
import { pullRequestTemplate, ticketTemplate } from "./templates.ts";

test("a good text is not refused", () => {
	assert.equal(wrongUpdate("Tabs open and close."), undefined);
	assert.equal(wrongUpdate("a".repeat(280)), undefined);
	assert.equal(wrongTitle("Splits"), undefined);
	assert.equal(wrongBody("word ".repeat(300)), undefined);
	assert.equal(wrongBody("Settings are in ~/.config/terminal"), undefined);
});

test("every reason to refuse is told", () => {
	assert.match(wrongUpdate(" ")!, /empty/);
	assert.match(wrongUpdate("one\n\ntwo")!, /one paragraph/);
	assert.match(wrongUpdate("a".repeat(281))!, /281 characters/);
	assert.match(wrongUpdate("see /home/someone/file")!, /home folder/);
	assert.match(wrongTitle("")!, /empty/);
	assert.match(wrongTitle("one\ntwo")!, /one line/);
	assert.match(wrongTitle("a".repeat(73))!, /73 characters/);
	assert.match(wrongBody("\n")!, /empty/);
	assert.match(wrongBody("word ".repeat(301))!, /301 words/);
	assert.match(wrongBody("open /Users/someone/x")!, /home folder/);
});

test("an agent reports at most three short bugs in a session", () => {
	assert.equal(wrongFound("Title", "It stops.", 2), undefined);
	assert.match(wrongFound("Title", "It stops.", 3)!, /already reported 3/);
	assert.match(wrongFound("Title", "a".repeat(281), 0)!, /281 characters/);
});

test("a new ticket has a title and a text", () => {
	assert.equal(wrongNew("Title", "It sends the wrong code."), undefined);
	assert.match(wrongNew("", "It sends the wrong code.")!, /title is empty/);
	assert.match(wrongNew("Title", " ")!, /ticket is empty/);
});

const parts = (texts: Record<string, string>) => Object.entries(texts).map(([part, text]) => ({ part, text }));
const ticketParts = { Why: "It is slow.", Do: "Make it fast.", "Not included": "None", Settings: "None", Expected: "- It is fast." };
const bugParts = { "What goes wrong": "It stops.", Steps: "None", "Should happen": "It goes on.", Measured: "None", Do: "Solve it.", Expected: "- It goes on." };
const resultParts = { "What works now": "It is fast.", "To try": "1. Start it.\n2. See that it is fast.", "Not solved": "None" };

test("each kind of text is made from its template", () => {
	assert.equal(fill(ticketTemplate("Feature"), parts(ticketParts)), "## Why\n\nIt is slow.\n\n## Do\n\nMake it fast.\n\n## Not included\n\nNone\n\n## Settings\n\nNone\n\n## Expected\n\n- It is fast.");
	assert.deepEqual(ticketTemplate("Task"), ticketTemplate("Feature"));
	assert.match(fill(ticketTemplate("Bug"), parts(bugParts)), /^## What goes wrong\n\nIt stops\.\n\n## Steps\n\nNone\n\n## Should happen\n/);
	const pullRequest = fill(pullRequestTemplate(), parts({ ...resultParts, Tickets: "Closes #1." }));
	assert.match(pullRequest, /^## What works now\n.*## To try\n\n1\. Start it\..*## Not solved\n.*## Tickets\n\nCloses #1\.$/s);
});

test("a good text fits its template", () => {
	assert.equal(wrongParts(ticketTemplate("Feature"), parts(ticketParts)), undefined);
	assert.equal(wrongParts(ticketTemplate("Bug"), parts(bugParts)), undefined);
	assert.equal(wrongParts(pullRequestTemplate(), parts(resultParts)), undefined);
	assert.equal(wrongParts(pullRequestTemplate(), parts({ ...resultParts, "To try": "None" })), undefined);
});

test("every part of a template is required", () => {
	const refused = (texts: Record<string, string>) => wrongParts(ticketTemplate("Feature"), parts({ ...ticketParts, ...texts }))!;
	assert.match(wrongParts(ticketTemplate("Feature"), parts(ticketParts).slice(1))!, /"Why" is missing\.$/);
	assert.match(refused({ Settings: " " }), /"Settings" is missing\. Write None/);
	assert.match(refused({ Do: "None" }), /"Do" can not be None/);
	assert.match(refused({ Expected: "- None" }), /"Expected" can not be None/);
	assert.match(refused({ Expected: "It is fast." }), /"Expected" is a list/);
	assert.match(refused({ Steps: "None" }), /"Steps" is not a part/);
	assert.match(refused({ Why: ["see ", "home", "someone"].join("/") }), /home folder/);
	assert.match(wrongParts(pullRequestTemplate(), parts({ ...resultParts, Tickets: "#1" }))!, /"Tickets" is not a part/);
});

test("only words count for the limit of a template", () => {
	const template = readTemplate("At most 3 words.\n\n## Do (never None, a list)\n\nThe result.\n");
	assert.equal(wrongParts(template, [{ part: "Do", text: "- one\n- two | --- |\n- three" }]), undefined);
	assert.equal(wrongParts(template, [{ part: "Do", text: "1. one\n2. two\n   ```sh\n   three\n   ```" }]), undefined);
	assert.match(wrongParts(template, [{ part: "Do", text: "- one two three four" }])!, /4 words, at most 3/);
	assert.equal(explain(template), 'At most 3 words. "Do" (a list) (never None): The result.');
});

test("only our own approved tickets are built", () => {
	const ticket = { number: 74, status: "Approved", author: "me" };
	assert.equal(wrongToBuild(ticket, "me"), undefined);
	assert.match(wrongToBuild({ ...ticket, status: "Refined" }, "me")!, /is in Refined/);
	assert.match(wrongToBuild({ ...ticket, author: "guest" }, "me")!, /written by guest/);
});

test("only a ticket that was started is finished", () => {
	const ticket = { number: 94, status: "Building", author: "me" };
	assert.equal(wrongToFinish(ticket, "me"), undefined);
	assert.match(wrongToFinish({ ...ticket, status: "Approved" }, "me")!, /start it first/);
	assert.match(wrongToFinish({ ...ticket, author: "guest" }, "me")!, /written by guest/);
});

const approved = (number: number, blockers: number[] = [], other: Partial<Ticket> = {}): Ticket =>
	({ number, blockers, title: "", status: "Approved", label: "core", type: "Feature", author: "me", ...other });

test("approved tickets are built in the order of the board, and what others wait for goes first", () => {
	assert.deepEqual(toBuild([approved(3), approved(1), approved(2)], "me"), [3, 1, 2]);
	assert.deepEqual(toBuild([approved(3), approved(1, [2]), approved(4), approved(2)], "me"), [3, 2, 1, 4]);
});

test("a ticket waits for one that is not approved or merged", () => {
	assert.deepEqual(toBuild([approved(1, [9]), approved(2, [1]), approved(3)], "me"), [3]);
	assert.deepEqual(toBuild([approved(1, [2]), approved(2, [], { status: "Refined" })], "me"), []);
	assert.deepEqual(toBuild([approved(1, [2]), approved(2, [1])], "me"), []);
});

test("a ticket for the ticket tools is for the main agent", () => {
	const tickets = [approved(1, [], { label: "tools" }), approved(2, [1]), approved(3, [2], { label: "tools" })];
	assert.deepEqual(toBuild(tickets, "me"), []);
	assert.deepEqual(forMainAgent(tickets, "me"), [1]);
});

test("what is in Next is worked out, what is in Backlog is not", () => {
	const tickets = [approved(3, [], { status: "Next" }), approved(1, [], { status: "Backlog" }), approved(2, [], { status: "Next" }), approved(4)];
	assert.deepEqual(toRefine(tickets), [3, 2]);
	assert.deepEqual(toBuild(tickets, "me"), [4]);
});

test("a ticket starts when it is still approved and what it waits for is built", () => {
	assert.equal(mayStart(approved(1), [], "me"), true);
	assert.equal(mayStart(approved(1, [2]), [2], "me"), true);
	assert.equal(mayStart(approved(1, [2]), [], "me"), false);
	assert.equal(mayStart(approved(1, [], { status: "Refined" }), [], "me"), false);
});

test("the label tools counts, also next to another label", () => {
	assert.equal(labelOf(["core", "tools"]), "tools");
	assert.equal(labelOf(["core"]), "core");
	assert.equal(labelOf([]), "-");
});

test("only a problem and new work are for the agent", () => {
	assert.equal(isForAgent({ kind: "stopped", text: "" }), true);
	assert.equal(isForAgent({ kind: "next", text: "" }), true);
	assert.equal(isForAgent({ kind: "ready", text: "" }), false);
	assert.equal(isForAgent({ kind: "merged", text: "" }), false);
});

test("news that is not understood is not lost", () => {
	assert.deepEqual(readNews('{"kind":"ready","text":"#75"}'), { kind: "ready", text: "#75" });
	assert.deepEqual(readNews("half a li"), { kind: "stopped", text: "half a li" });
});

test("a ticket never waits for itself", () => {
	const tickets = [{ number: 1, blockers: [2] }, { number: 2, blockers: [3] }, { number: 3, blockers: [] }];
	assert.equal(wrongOrder(1, [2, 3], tickets), undefined);
	assert.match(wrongOrder(3, [3], tickets)!, /wait for itself/);
	assert.match(wrongOrder(3, [1], tickets)!, /wait for itself/);
});

test("only what changes in the order is sent to GitHub", () => {
	assert.deepEqual(orderChanges([11, 12], [12, 13, 13]), { added: [13], removed: [11] });
	assert.deepEqual(orderChanges([11, 12], []), { added: [], removed: [11, 12] });
});

test("a column is found by its name", () => {
	const columns = [{ id: "a1", name: "Ideas" }, { id: "b2", name: "Next" }];
	assert.equal(columnId(columns, "Next"), "b2");
	assert.throws(() => columnId(columns, "Refined"), /no column Refined/);
});

test("a folder has the number and a short name", () => {
	assert.equal(folderName(74, "Splits, like in tmux!"), "74-splits-like-in-tmux");
	assert.equal(folderName(8, "a".repeat(39) + " tail"), "8-" + "a".repeat(39));
});

test("a ticket is one line, and tells when it is from someone else", () => {
	const ticket = { number: 74, title: "Splits", status: "Refined", label: "core", type: "Feature", author: "me", blockers: [] };
	assert.equal(line(ticket, "me"), "#74 Refined Feature core Splits");
	assert.equal(line({ ...ticket, type: "Bug" }, "me"), "#74 Refined Bug core Splits");
	assert.equal(line({ ...ticket, blockers: [72, 73] }, "me"), "#74 Refined Feature core Splits (waits for #72, #73)");
	assert.equal(line({ ...ticket, author: "guest" }, "me"), "#74 Refined Feature core Splits (by guest)");
});

test("the list only counts what is for later", () => {
	const tickets = [approved(1, [], { status: "Ideas" }), approved(2, [], { status: "Backlog" }), approved(3, [], { status: "Ideas" }), approved(4)];
	assert.equal(list(tickets, "me"), "#4 Approved Feature core \nIdeas: 2, Backlog: 1");
	assert.equal(list(tickets, "me", "Backlog"), "#2 Backlog Feature core ");
	assert.equal(list(tickets, "me", "Next"), "No tickets.");
});
