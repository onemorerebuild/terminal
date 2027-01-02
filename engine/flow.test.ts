import * as assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { type TestContext, test } from "node:test";
import { EXAMPLE_FLOW } from "./agreement.ts";
import { readFlow } from "./flow.ts";

const FLOW = `
name: ticket
column: Engine
look_every_seconds: 60
steps:
  prepare:
    script: prepare
    next: { ready: build }
  build:
    agent: builder
    skills: [unit-tests, writing-rust]
    model:
      Simple: anthropic/claude-haiku-5-5:medium
      Light: anthropic/claude-sonnet-5-6:low
      Normal: anthropic/claude-sonnet-5-6:medium
      Heavy: anthropic/claude-opus-5-6:high
    at_most: 5
    next: { built: check, question: user }
  check:
    script: check
    next: { right: done, wrong: build }
`;

const PARTS = ["engine/steps/prepare.ts", "engine/steps/check.ts", "engine/profiles/builder.md", ".pi/team/skills/unit-tests/SKILL.md", ".pi/team/skills/writing-rust/SKILL.md"];

function folderWith(context: TestContext, files: string[]): string {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), "flow-"));
	context.after(() => fs.rmSync(root, { recursive: true }));
	for (const file of files) {
		fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
		fs.writeFileSync(path.join(root, file), "");
	}
	return root;
}

function mistakes(context: TestContext, text: string, files = PARTS): string[] {
	const read = readFlow(text, folderWith(context, files));
	return "mistakes" in read ? read.mistakes : [];
}

test("a flow as in the agreement is read", (context) => {
	assert.deepEqual(readFlow(FLOW, folderWith(context, PARTS)), { flow: EXAMPLE_FLOW });
});

test("a script, profile or skill that is not there is refused with its name", (context) => {
	assert.deepEqual(mistakes(context, FLOW, []), [
		"step prepare: there is no engine/steps/prepare.ts",
		"step build: there is no engine/profiles/builder.md",
		"step build: there is no .pi/team/skills/unit-tests",
		"step build: there is no .pi/team/skills/writing-rust",
		"step check: there is no engine/steps/check.ts",
	]);
});

test("a misspelled field is refused with its step", (context) => {
	const found = mistakes(context, FLOW.replace("next: { right", "nxt: { right"));
	assert.deepEqual(found, ["step check: unknown field nxt", "step check: missing field next"]);
});

test("every mistake is shown", (context) => {
	const text = FLOW.replace("column: Engine\n", "").replace("ready: build", "ready: biuld");
	assert.deepEqual(mistakes(context, text), [
		"the flow: missing field column",
		"step prepare: ready goes to biuld, which is no step",
		"step build: never reached",
		"step check: never reached",
	]);
});

test("a way back needs at_most on one of its steps", (context) => {
	const without = FLOW.replace("    at_most: 5\n", "");
	assert.deepEqual(mistakes(context, without), ["steps build, check: a way back without at_most, which could go round forever"]);
	assert.deepEqual(mistakes(context, without.replace("    script: check\n", "    script: check\n    at_most: 2\n")), []);
	assert.deepEqual(mistakes(context, FLOW.replace("ready: build", "ready: build, again: prepare")), ["step prepare: a way back without at_most, which could go round forever"]);
});

test("each difficulty needs its model", (context) => {
	const text = FLOW.replace("      Heavy: anthropic", "      Hevy: anthropic");
	assert.deepEqual(mistakes(context, text), ["step build: unknown field model.Hevy", "step build: no model for Heavy"]);
});

test("a value of the wrong kind is refused, not a crash", (context) => {
	const text = FLOW.replace("at_most: 5", "at_most: often").replace("skills: [unit-tests, writing-rust]", "skills: unit-tests").replace("next: { ready: build }", "next: build");
	assert.deepEqual(mistakes(context, text).slice(0, 3), [
		"step prepare: next must be a list of outcomes, each with where it goes",
		"step build: skills must be a list of names",
		"step build: at_most must be a whole number of 1 or more",
	]);
	assert.deepEqual(mistakes(context, ""), ["the flow: must have name, column, look_every_seconds and steps"]);
});

test("an outcome can not be wait", (context) => {
	assert.deepEqual(mistakes(context, FLOW.replace("question: user", "wait: user")), ["step build: next can not have wait, a script can always give it"]);
});

test("a text that is not one YAML document gives a message", (context) => {
	for (const text of ["steps: [", "name: a\n---\nname: b"]) {
		const found = mistakes(context, text);
		assert.equal(found.length, 1);
		assert.match(found[0], /^the flow: not YAML/);
	}
});

test("the command shows what is wrong and ends with an error code", (context) => {
	const file = path.join(folderWith(context, []), "flow.yaml");
	fs.writeFileSync(file, FLOW.replace("column: Engine\n", "").replace("ready: build", "ready: biuld"));
	const run = spawnSync(process.execPath, [path.join(import.meta.dirname, "flow.ts"), file], { encoding: "utf8" });
	assert.equal(run.status, 1);
	assert.match(run.stderr, /missing field column/);
	assert.match(run.stderr, /goes to biuld/);
});

test("a step that is written twice is refused, not silently dropped", (context) => {
	assert.deepEqual(mistakes(context, `${FLOW}  check:\n    script: check\n    next: { right: done, wrong: build }\n`), ["the flow: not YAML. check is there twice"]);
});

test("the flow of the engine is right", () => {
	const read = readFlow(fs.readFileSync(path.join(import.meta.dirname, "flow.yaml"), "utf8"));
	assert.deepEqual("mistakes" in read ? read.mistakes : [], []);
});
