// Starts an agent of a round, that has no ticket of its own.
import * as fs from "node:fs";
import * as path from "node:path";
import { logs, longCommand, queueFile, root, TookTooLong } from "./github.ts";
import { agentArgs, type Profile, toolProblemIn, withSkills } from "./profiles.ts";
import { wentOnByItself } from "./progress.ts";
import { changeQueue } from "./queue.ts";
import { changeRefiner, type Refiner } from "./refiners.ts";
import { startAgainOnce } from "./schedule.ts";
import { overTimeText } from "./standstill.ts";
import { longestMinutes } from "./templates.ts";

const AGENT_MINUTES = 60;

type RefiningRole = "refine" | "check" | "plan";

export async function roundAgent(profile: Profile, role: RefiningRole | "keep", session: string, task: string, minutes = AGENT_MINUTES, logName = session): Promise<void> {
	const { model } = profile;
	if (!model) throw new Error(`The profile ${profile.name} has no model.`);
	const args = ["-p", "-na", "-nc", "--session-id", session, "-e", path.join(import.meta.dirname, "index.ts"), ...agentArgs(root, { ...profile, model }), withSkills(profile, task)];
	const log = path.join(logs, `${logName}.log`);
	const env = ["-u", "TICKET", `TICKET_ROLE=${role}`, `TICKET_PROFILE=${profile.name}`, `TICKET_TOOLS=${profile.tools.join(",")}`, `REFINER=${process.pid}`];
	try {
		await longCommand("env", [...env, "pi", ...args], root, log, minutes);
	} catch (error) {
		const reason = toolProblemIn(fs.readFileSync(log, "utf8"));
		throw reason ? new Error(reason) : error;
	}
}

/** What the monitor and the other refiners see of this process. */
const thisRefiner = (news: Partial<Refiner>) => changeQueue(queueFile, (queue) => changeRefiner(queue, process.pid, news));

/** Until its next agent starts, which can take long, nothing is over its time. */
export const waitsFor = (step: Refiner["step"]) => thisRefiner({ step, since: undefined });

/** The refiner, the checker or the planner. The first time that it is over its longest time it goes on in its own session. */
export async function refiningAgent(profile: Profile, role: RefiningRole, session: string, task: string, tickets: number[], logName = session): Promise<void> {
	const longest = longestMinutes(root).refine;
	let triedAgain = false;
	const start = () => {
		thisRefiner({ since: Date.now(), triedAgain, log: logName });
		return roundAgent(profile, role, session, task, triedAgain ? AGENT_MINUTES : longest, logName);
	};
	await startAgainOnce(start, async (error) => {
		if (!(error instanceof TookTooLong)) throw error;
		triedAgain = true;
		for (const number of tickets) await wentOnByItself(number, overTimeText(`The ${profile.name}`, longest));
	});
}
