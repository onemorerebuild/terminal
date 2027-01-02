// A run is a `systemd` unit of the user: it goes on without the engine, and its name can run only once.
import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { promisify } from "node:util";
import { type Result, resultFile } from "./agreement.ts";

const execute = promisify(execFile);

/** `start` counts the starts of the run, from 1. */
export type Run = { unit: string; folder: string; start: number };

export type RunState = { state: "not started" } | { state: "runs" } | { state: "ended"; result: Result } | { state: "gone" };

const startedFile = (folder: string, start: number) => path.join(folder, `started-${start}`);
const isStarted = ({ folder, start }: Run) => fs.existsSync(startedFile(folder, start));

/** Makes the folder of a run that has no start yet. */
export function prepare(folder: string): void {
	fs.mkdirSync(folder, { recursive: true });
	fs.writeFileSync(startedFile(folder, 0), "");
}

/** Each start runs once, however often it is asked, and also when `systemd` gets the question late. */
export async function start(run: Run, program: string): Promise<void> {
	if (isStarted(run)) return;
	const { unit, folder, start } = run;
	const before = (...command: string[]) => `--property=ExecStartPre=/usr/bin/env ${command.map((word) => JSON.stringify(word)).join(" ")}`;
	try {
		await execute("systemd-run", [
			"--user",
			// A failed unit would keep its name taken.
			"--collect",
			`--unit=${unit}`,
			"--setenv=HOME",
			"--setenv=PATH",
			`--property=StandardOutput=append:${path.join(folder, "log")}`,
			// Only one unit can move it, and one that can not does not run the program.
			before("mv", startedFile(folder, start - 1), startedFile(folder, start)),
			// The start before this one left its result.
			before("rm", "-f", resultFile(folder)),
			"--",
			process.execPath,
			program,
			folder,
		]);
	} catch (error) {
		if (!isStarted(run) && !(error as { stderr?: string }).stderr?.includes("was already loaded")) throw error;
	}
}

export async function look(run: Run): Promise<RunState> {
	const { unit, folder } = run;
	// Seen before the unit is asked: one that starts in between is not taken for gone.
	const wasStarted = isStarted(run);
	// Asked before the result is read: a run that ends in between has written it by then.
	if (await runs(unit)) return { state: "runs" };
	if (!wasStarted) return { state: "not started" };
	const result = readResult(folder);
	return result ? { state: "ended", result } : { state: "gone" };
}

/** Ends the program and everything it started, also what it put in the background. */
export async function stop({ unit }: Run): Promise<void> {
	try {
		await execute("systemctl", ["--user", "stop", unit]);
	} catch (error) {
		const NOT_LOADED = 5;
		if ((error as { code?: number }).code !== NOT_LOADED) throw error;
	}
}

// `show` also answers for a unit that does not exist, and fails only when `systemd` can not be asked.
async function runs(unit: string): Promise<boolean> {
	const { stdout } = await execute("systemctl", ["--user", "show", "--property=ActiveState", "--value", unit]);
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
