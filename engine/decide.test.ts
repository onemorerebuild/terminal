import assert from "node:assert/strict";
import { test } from "node:test";
import { branchName, EXAMPLE_FLOW, EXAMPLE_JOB, treeFolder } from "./agreement.ts";
import type { InColumn } from "./board.ts";
import { decide, type Place } from "./decide.ts";
import { jobOf } from "./job.ts";
import type { Run, Ticket } from "./memory.ts";

const STOPPED = "2027-01-02T10:00:00.500Z";
const ticket = (news: Partial<Ticket> = {}): Ticket => ({ number: 302, title: EXAMPLE_JOB.ticket.title, flow: "", step: "build", try: 1, state: "runs", why: null, placed: null, since: STOPPED, answer: null, ...news });

/** A run that ended, unless `news` says something else. */
const run = (step: string, attempt: number, outcome: string | null, news: Partial<Run> = {}): Run => ({
	ticket: 302, step, try: attempt, starts: 1, gone: 0, main_commit: "abc", started: STOPPED, ended: STOPPED, outcome, text: `text of ${step}-${attempt}`,
	difficulty: null, model: null, input: null, output: null, cache_read: null, cache_write: null, cost: null, files_changed: null, lines_changed: null, ...news,
});
const gone = (times: number, starts: number) => run("build", 1, null, { gone: times, starts, text: null });
const built = (times: number) => Array.from({ length: times }, (_, index) => run("build", index + 1, "built"));

const PLACED = "2027-01-02T09:00:00Z";
const inColumn = (since = PLACED): InColumn => ({ number: 302, since, ticket: EXAMPLE_JOB.ticket });
const refused: InColumn = { number: 302, since: PLACED, refused: "it has no difficulty" };
const choose = (remembered: Ticket, runs: Run[], place: Place = inColumn(), isRegularLook = true) => decide(remembered, EXAMPLE_FLOW, runs, place, isRegularLook);

test("the outcome of a run chooses where the ticket goes, wherever the ticket is", () => {
	for (const place of [inColumn(), refused, "out", "closed"] as Place[]) {
		assert.deepEqual(choose(ticket(), [run("build", 1, "built")], place), { do: "move", to: "check" });
		assert.deepEqual(choose(ticket({ step: "check" }), [run("check", 1, "right")], place), { do: "finish" });
	}
	for (const outcome of ["question", "not in the flow"]) {
		const decision = choose(ticket(), [run("build", 1, outcome)]);
		assert.ok(decision.do === "give to user" && decision.why.includes(outcome) && decision.why.includes("text of build-1"), outcome);
	}
});

test("a run that is gone starts again once, and then goes to the user", () => {
	assert.equal(choose(ticket(), [run("build", 1, null, { ended: null })]).do, "nothing");
	assert.equal(choose(ticket(), [gone(1, 1)]).do, "start again");
	assert.equal(choose(ticket(), [gone(2, 2)]).do, "give to user");
});

test("a step may be tried as often as at_most says, and once more when the user lets it go on", () => {
	const sent = (times: number) => [...built(times), run("check", times, "wrong")];
	assert.equal(choose(ticket({ try: 5 }), sent(4)).do, "start");
	const stopped = choose(ticket({ try: 6 }), sent(5));
	assert.ok(stopped.do === "give to user" && /`build` was already tried 5 times.*`check` gave `wrong`:\n\ntext of check-5/.test(stopped.why), JSON.stringify(stopped));
	assert.equal(choose(ticket({ try: 6, answer: "" }), sent(5)).do, "start");
	assert.equal(choose(ticket({ try: 7 }), sent(6)).do, "give to user");
});

test("only a ticket that is put back after it stopped goes on", () => {
	const stopped = ticket({ state: "user", why: "a question", placed: PLACED });
	const question = [run("build", 1, "question")];
	assert.equal(choose(stopped, question).do, "nothing");
	assert.equal(choose(stopped, question, "out").do, "nothing");
	assert.equal(choose(stopped, question, inColumn("2027-01-02T09:00:30Z")).do, "go on");
	// It was outside when it stopped.
	assert.equal(choose({ ...stopped, placed: null }, question).do, "go on");
});

test("out of the column nothing starts, and a closed ticket only looks again when it waited", () => {
	const wait = [run("build", 1, "wait")];
	const notStarted = [gone(0, 0)];
	const starts = (place: Place) => [[], notStarted, [gone(1, 1)], wait, [gone(1, 3)]].map((runs) => choose(ticket(), runs, place).do);
	assert.deepEqual(starts(inColumn()), ["start", "start again", "start again", "start again", "start again"]);
	assert.deepEqual(starts("out"), ["nothing", "nothing", "nothing", "nothing", "nothing"]);
	assert.deepEqual(starts("closed"), ["nothing", "nothing", "nothing", "start again", "start again"]);
	assert.deepEqual(starts(refused), ["nothing", "start again", "start again", "start again", "start again"]);
	assert.equal(choose(ticket(), wait, inColumn(), false).do, "nothing");
});

test("a new try knows who sent it, the answer, and the runs of agents, and keeps the title of the start", () => {
	const runs = [run("prepare", 1, "ready"), run("build", 1, "built"), run("check", 1, "wrong"), run("build", 2, null, { gone: 2 }), run("build", 3, "question")];
	const renamed = { ...EXAMPLE_JOB.ticket, title: "Another title" };
	const job = jobOf(ticket({ try: 4, answer: "Slow." }), renamed, EXAMPLE_FLOW, runs);
	assert.deepEqual(job, {
		...EXAMPLE_JOB,
		ticket: renamed,
		try: 4,
		worktree: treeFolder(302, "The cursor blinks"),
		branch: branchName(302, "The cursor blinks"),
		from: { step: "check", outcome: "wrong", text: "text of check-1" },
		answer: "Slow.",
		runs: [
			{ step: "build", try: 1, agent: "builder", outcome: "built", text: "text of build-1" },
			{ step: "build", try: 3, agent: "builder", outcome: "question", text: "text of build-3" },
		],
		agent: { ...EXAMPLE_JOB.agent, session: EXAMPLE_JOB.agent!.session.replace("build-2", "build-4") },
	});

	const first = jobOf(ticket({ step: "prepare" }), EXAMPLE_JOB.ticket, EXAMPLE_FLOW, []);
	assert.deepEqual([first.try, "from" in first, "answer" in first, "agent" in first], [1, false, false, false]);
});
