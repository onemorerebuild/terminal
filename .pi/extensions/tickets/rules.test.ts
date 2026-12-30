import assert from "node:assert/strict";
import { test } from "node:test";
import { folderName, forMainAgent, isForAgent, labelOf, line, mayStart, orderChanges, readNews, toBuild, type Ticket, wrongBody, wrongFound, wrongNew, wrongOrder, wrongTitle, wrongToBuild, wrongToFinish, wrongUpdate } from "./rules.ts";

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

test("only our own approved tickets are built", () => {
	const ticket = { number: 74, status: "Approved", author: "me" };
	assert.equal(wrongToBuild(ticket, "me"), undefined);
	assert.match(wrongToBuild({ ...ticket, status: "Refine" }, "me")!, /is in Refine/);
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
	assert.deepEqual(toBuild([approved(1, [2]), approved(2, [], { status: "Refine" })], "me"), []);
	assert.deepEqual(toBuild([approved(1, [2]), approved(2, [1])], "me"), []);
});

test("a ticket for the ticket tools is for the main agent", () => {
	const tickets = [approved(1, [], { label: "tools" }), approved(2, [1]), approved(3, [2], { label: "tools" })];
	assert.deepEqual(toBuild(tickets, "me"), []);
	assert.deepEqual(forMainAgent(tickets, "me"), [1]);
});

test("a ticket starts when it is still approved and what it waits for is built", () => {
	assert.equal(mayStart(approved(1), [], "me"), true);
	assert.equal(mayStart(approved(1, [2]), [2], "me"), true);
	assert.equal(mayStart(approved(1, [2]), [], "me"), false);
	assert.equal(mayStart(approved(1, [], { status: "Refine" }), [], "me"), false);
});

test("the label tools counts, also next to another label", () => {
	assert.equal(labelOf(["core", "tools"]), "tools");
	assert.equal(labelOf(["core"]), "core");
	assert.equal(labelOf([]), "-");
});

test("only a problem is for the agent", () => {
	assert.equal(isForAgent({ kind: "stopped", text: "" }), true);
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

test("a folder has the number and a short name", () => {
	assert.equal(folderName(74, "Splits, like in tmux!"), "74-splits-like-in-tmux");
	assert.equal(folderName(8, "a".repeat(39) + " tail"), "8-" + "a".repeat(39));
});

test("a ticket is one line, and tells when it is from someone else", () => {
	const ticket = { number: 74, title: "Splits", status: "Refine", label: "core", type: "Feature", author: "me", blockers: [] };
	assert.equal(line(ticket, "me"), "#74 Refine Feature core Splits");
	assert.equal(line({ ...ticket, type: "Bug" }, "me"), "#74 Refine Bug core Splits");
	assert.equal(line({ ...ticket, blockers: [72, 73] }, "me"), "#74 Refine Feature core Splits (waits for #72, #73)");
	assert.equal(line({ ...ticket, author: "guest" }, "me"), "#74 Refine Feature core Splits (by guest)");
});
