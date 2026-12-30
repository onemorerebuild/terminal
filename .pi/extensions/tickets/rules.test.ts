import assert from "node:assert/strict";
import { test } from "node:test";
import { folderName, isForAgent, line, readNews, wrongBody, wrongTitle, wrongToBuild, wrongUpdate } from "./rules.ts";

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

test("only our own approved tickets are built", () => {
	const ticket = { number: 74, status: "Approved", author: "me" };
	assert.equal(wrongToBuild(ticket, "me"), undefined);
	assert.match(wrongToBuild({ ...ticket, status: "Refine" }, "me")!, /is in Refine/);
	assert.match(wrongToBuild({ ...ticket, author: "guest" }, "me")!, /written by guest/);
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

test("a folder has the number and a short name", () => {
	assert.equal(folderName(74, "Splits, like in tmux!"), "74-splits-like-in-tmux");
	assert.equal(folderName(8, "a".repeat(39) + " tail"), "8-" + "a".repeat(39));
});

test("a ticket is one line, and tells when it is from someone else", () => {
	const ticket = { number: 74, title: "Splits", status: "Refine", label: "core", author: "me" };
	assert.equal(line(ticket, "me"), "#74 Refine core Splits");
	assert.equal(line({ ...ticket, author: "guest" }, "me"), "#74 Refine core Splits (by guest)");
});
