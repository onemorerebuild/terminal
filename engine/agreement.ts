// What the parts of the engine agree on, so that they fit together.
import * as os from "node:os";
import * as path from "node:path";
import { folderName } from "../.pi/extensions/tickets/rules.ts";

/** Where an outcome can go, besides a step. */
export const USER = "user";
export const DONE = "done";

/** An outcome that a script can always give, and that `next` does not have: the same try runs again at the next look. */
export const WAIT = "wait";

/** A name in `difficulties` of `.pi/team/settings.json`. */
export type Difficulty = string;

export type Step = {
	/** For each outcome the name of a step, `user` or `done`. The step can be an earlier one. */
	next: Record<string, string>;
	/** How often a ticket may enter the step. After that it goes to the user. */
	at_most?: number;
} & ({ script: string } | { agent: string; skills: string[]; model: Record<Difficulty, string> });

/** The first step starts. */
export type Flow = { name: string; column: string; look_every_seconds: number; steps: Record<string, Step> };

export type Ticket = { number: number; title: string; text: string; type: string; label: string; difficulty: Difficulty };

/** One try of an agent step that is over. `agent` is its profile. */
export type PastRun = { step: string; try: number; agent: string; outcome: string; text: string };

/** `job.json`, the input of a program. A program gets its run folder as only argument. */
export type Job = {
	ticket: Ticket;
	step: string;
	try: number;
	outcomes: string[];
	worktree: string;
	branch: string;
	/** The step that sent the ticket here. The first step has none. */
	from?: { step: string; outcome: string; text: string };
	/** Only after the user let the ticket go on, and empty when no answer was given. */
	answer?: string;
	/** In the order in which they ran. */
	runs: PastRun[];
	/** Only for an agent step. `session` is the file of its `pi` session. */
	agent?: { profile: string; skills: string[]; model: string; session: string };
};

export type Usage = {
	model: string;
	tokens: { input: number; output: number; cache_read: number; cache_write: number };
	cost: number;
	seconds: number;
	files_changed: number;
	lines_changed: number;
};

/** `result.json`, written in one go. A script can always run again without harm. */
export type Result = { outcome: string; text: string; usage?: Usage };

export const engineFolder = () => path.join(os.homedir(), ".worktrees/terminal-engine");
export const memoryFile = () => path.join(engineFolder(), "memory.db");

// The title of a ticket is the one it had at the start: a new title changes neither worktree nor branch.
export const treeFolder = (number: number, title: string) => path.join(engineFolder(), "trees", folderName(number, title));
export const branchName = (number: number, title: string) => `ticket/${folderName(number, title)}`;

export const runFolder = (number: number, step: string, attempt: number) => path.join(engineFolder(), "runs", String(number), `${step}-${attempt}`);
export const jobFile = (run: string) => path.join(run, "job.json");
export const resultFile = (run: string) => path.join(run, "result.json");

/** The `systemd` unit of a run. */
export const unitName = (number: number, step: string, attempt: number) => `terminal-engine-${number}-${step}-${attempt}`;

export const scriptFile = (script: string) => path.join(import.meta.dirname, "steps", `${script}.ts`);
export const profileFile = (profile: string) => path.join(import.meta.dirname, "profiles", `${profile}.md`);

export const EXAMPLE_FLOW: Flow = {
	name: "ticket",
	column: "Engine",
	look_every_seconds: 60,
	steps: {
		prepare: { script: "prepare", next: { ready: "build" } },
		build: {
			agent: "builder",
			skills: ["unit-tests", "writing-rust"],
			model: {
				Simple: "anthropic/claude-haiku-5-5:medium",
				Light: "anthropic/claude-sonnet-5-6:low",
				Normal: "anthropic/claude-sonnet-5-6:medium",
				Heavy: "anthropic/claude-opus-5-6:high",
			},
			at_most: 5,
			next: { built: "check", question: USER },
		},
		check: { script: "check", next: { right: DONE, wrong: "build" } },
	},
};

const EXAMPLE_TITLE = "The cursor blinks";
const EXAMPLE_RUN = runFolder(302, "build", 2);

/** The second try of `build` in the example flow, after `check` sent it back. */
export const EXAMPLE_JOB: Job = {
	ticket: { number: 302, title: EXAMPLE_TITLE, text: "## Do\n\nThe cursor blinks.", type: "Task", label: "window", difficulty: "Light" },
	step: "build",
	try: 2,
	outcomes: ["built", "question"],
	worktree: treeFolder(302, EXAMPLE_TITLE),
	branch: branchName(302, EXAMPLE_TITLE),
	from: { step: "check", outcome: "wrong", text: "There are changes without a commit." },
	runs: [{ step: "build", try: 1, agent: "builder", outcome: "built", text: "The cursor blinks now." }],
	agent: {
		profile: "builder",
		skills: ["unit-tests", "writing-rust"],
		model: "anthropic/claude-sonnet-5-6:low",
		session: path.join(EXAMPLE_RUN, "session.jsonl"),
	},
};

export const EXAMPLE_RESULT: Result = {
	outcome: "built",
	text: "The change has its commit.",
	usage: {
		model: "anthropic/claude-sonnet-5-6:low",
		tokens: { input: 1200, output: 800, cache_read: 30000, cache_write: 4000 },
		cost: 0.05,
		seconds: 90,
		files_changed: 2,
		lines_changed: 14,
	},
};
