// Plays the two commands of `systemd` in a test: a unit goes on without who started it, and a name that runs is refused.
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

/** Has a folder for each unit that runs, with its process. */
const unitsFolder = (home: string) => path.join(home, "units");

/** Runs what comes before the program, then the program, and gives the name free however that went. */
const unitScript = (before: string[]) => `echo $$ > "$0/pid"; ${[...before, '"$@"'].join(" && ")}; rm -r "$0"`;

function startUnit(home: string, args: string[]): void {
	const end = args.indexOf("--");
	const valuesOf = (option: string) => args.slice(0, end).filter((arg) => arg.startsWith(`${option}=`)).map((arg) => arg.slice(option.length + 1));
	const [unit] = valuesOf("--unit");
	const folder = path.join(unitsFolder(home), unit);
	fs.mkdirSync(unitsFolder(home), { recursive: true });
	try {
		fs.mkdirSync(folder);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
		console.error(`Failed to start transient service unit: Unit ${unit}.service was already loaded or has a fragment file.`);
		process.exit(1);
	}
	const log = fs.openSync(valuesOf("--property=StandardOutput")[0].replace("append:", ""), "a");
	// A real unit does not get the folder or the environment of who started it either.
	const env = Object.fromEntries(valuesOf("--setenv").map((name) => [name, process.env[name]]));
	const script = unitScript(valuesOf("--property=ExecStartPre"));
	spawn("sh", ["-c", script, folder, ...args.slice(end + 1)], { cwd: home, env, detached: true, stdio: ["ignore", log, log] }).unref();
}

function showState(home: string, args: string[]): void {
	const unit = args.at(-1)!;
	if (args.slice(0, -1).join(" ") !== "--user show --property=ActiveState --value") throw new Error(`Not played: systemctl ${args.join(" ")}`);
	console.log(fs.existsSync(path.join(unitsFolder(home), unit)) ? "active" : "inactive");
}

/** Ends every unit that still runs, with everything it started. */
export function stopUnits(home: string): void {
	if (!fs.existsSync(unitsFolder(home))) return;
	for (const unit of fs.readdirSync(unitsFolder(home))) {
		try {
			process.kill(-Number(fs.readFileSync(path.join(unitsFolder(home), unit, "pid"), "utf8")), "SIGKILL");
		} catch {
			// It ended meanwhile.
		}
	}
}

if (import.meta.main) {
	const [program, ...args] = process.argv.slice(2);
	(program === "systemd-run" ? startUnit : showState)(process.env.HOME!, args);
}
