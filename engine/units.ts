// A run is a `systemd` unit of the user: it goes on without the engine, and its name can run only once.
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { promisify } from "node:util";
import { type Result, resultFile } from "./agreement.ts";

const run = promisify(execFile);

export type Run = { unit: string; folder: string };

export type RunState = { state: "runs" } | { state: "ended"; result: Result } | { state: "gone" };

/** Does nothing when the unit already runs. */
export async function start({ unit, folder }: Run, program: string): Promise<void> {
	try {
		await run("systemd-run", [
			"--user",
			// A failed unit would keep its name taken.
			"--collect",
			`--unit=${unit}`,
			"--setenv=HOME",
			"--setenv=PATH",
			`--property=StandardOutput=append:${path.join(folder, "log")}`,
			// An earlier try of this name left its result. Only a unit that does start may remove it.
			`--property=ExecStartPre=/usr/bin/env rm -f ${JSON.stringify(resultFile(folder))}`,
			"--",
			process.execPath,
			program,
			folder,
		]);
	} catch (error) {
		if (!(error as { stderr?: string }).stderr?.includes("was already loaded")) throw error;
	}
}

export async function look({ unit, folder }: Run): Promise<RunState> {
	// Asked before the result is read: a run that ends in between has written it by then.
	if (await runs(unit)) return { state: "runs" };
	const result = readResult(folder);
	return result ? { state: "ended", result } : { state: "gone" };
}

/** Ends the program and everything it started, also what it put in the background. */
export async function stop({ unit }: Run): Promise<void> {
	try {
		await run("systemctl", ["--user", "stop", unit]);
	} catch (error) {
		const NOT_LOADED = 5;
		if ((error as { code?: number }).code !== NOT_LOADED) throw error;
	}
}

// `show` also answers for a unit that does not exist, and fails only when `systemd` can not be asked.
async function runs(unit: string): Promise<boolean> {
	const { stdout } = await run("systemctl", ["--user", "show", "--property=ActiveState", "--value", unit]);
	return !["inactive", "failed"].includes(stdout.trim());
}

function readResult(folder: string): Result | undefined {
	try {
		const result = JSON.parse(fs.readFileSync(resultFile(folder), "utf8"));
		return typeof result?.outcome === "string" && typeof result.text === "string" ? result : undefined;
	} catch (error) {
		if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
		throw error;
	}
}
