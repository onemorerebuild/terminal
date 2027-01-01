import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "../../../..");
const run = () => execFileSync(process.execPath, [join(import.meta.dirname, "measure.ts")], { cwd: root, encoding: "utf8" });

test("the table is the same when the command runs again", () => {
	assert.equal(run(), run());
});

test("every pitfall name is in the list once", () => {
	const names = readFileSync(join(root, ".pi/team/skills/pitfalls.md"), "utf8")
		.split("\n")
		.filter((line) => line.startsWith("| ") && !line.startsWith("| Name") && !line.startsWith("| ---"))
		.map((line) => line.split("|")[1].trim());
	assert.deepEqual([...new Set(names)], names);
});
