// What every script of a step does: read its job and give its result.
import * as fs from "node:fs";
import { type Job, jobFile, type Result, resultFile } from "./agreement.ts";

export async function runScript(work: (job: Job, run: string) => Promise<Result>): Promise<void> {
	const run = process.argv[2];
	const result = await work(JSON.parse(fs.readFileSync(jobFile(run), "utf8")), run);
	const file = resultFile(run);
	// Moved there in one step, so nobody reads half of it.
	fs.writeFileSync(`${file}.part`, JSON.stringify(result));
	fs.renameSync(`${file}.part`, file);
}
