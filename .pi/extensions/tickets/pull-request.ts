// How far the open pull request to main is: if it can be merged, or what it waits for.
import * as fs from "node:fs";

/** The branch of the pull request to `main`. */
export const BRANCH = "to-main";

/** What `gh pr checks` says about one check. A check that ended as "neutral" is also `skipping`. */
export type Check = { name: string; bucket: "pass" | "skipping" | "pending" | "fail" | "cancel"; link: string };

/** The link of each check that was run again, by its name. */
type RunAgain = Record<string, string>;

export type OpenPullRequest = {
	commit: string;
	state: "checks" | "collides" | "failed" | "ready";
	/** Since when it is in this state, for the checks since they last started. */
	since: number;
	runAgain: RunAgain;
	/** What the user was told about this commit. */
	told: string[];
	/** Its checks were over their longest time once. */
	triedAgain?: boolean;
};

export const opened = (commit: string): OpenPullRequest => ({ commit, state: "checks", since: Date.now(), runAgain: {}, told: [] });

export const readPullRequest = (file: string): OpenPullRequest | undefined => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : undefined);

/** These checks are stopped, and will be run again, also when that was done before. */
export const withStopped = (now: OpenPullRequest, stopped: Check[]): OpenPullRequest => ({
	...now,
	since: Date.now(),
	triedAgain: true,
	runAgain: Object.fromEntries(Object.entries(now.runAgain).filter(([name]) => !stopped.some((check) => check.name === name))),
});

export const hasFailed = ({ bucket }: Check) => bucket === "fail" || bucket === "cancel";

const runIn = (link: string) => link.match(/\/actions\/runs\/(\d+)/)?.[1];

/** Only a check of GitHub Actions can be run again. An app can have a link that looks like a run, on its own site. */
export const isOfActions = ({ link }: Check, pullRequest: string) => link.startsWith(`${new URL(pullRequest).origin}/`) && runIn(link) !== undefined;

type ChecksAnswer = { state: "checks" | "ready" } | { state: "failed"; failed: string[] } | { state: "run again"; checks: Check[] };

/** Each check that failed is run once more. */
export function answerOfChecks(checks: Check[], runAgain: RunAgain): ChecksAnswer {
	const failed = checks.filter(hasFailed);
	// Just after it opened there are no checks yet, and just after a check is run again GitHub can still give the old one.
	const isWaiting = !checks.length || checks.some(({ bucket }) => bucket === "pending") || failed.some(({ name, link }) => runAgain[name] === link);
	if (isWaiting) return { state: "checks" };
	if (!failed.length) return { state: "ready" };
	const first = failed.filter(({ name }) => !(name in runAgain));
	return first.length ? { state: "run again", checks: first } : { state: "failed", failed: failed.map(({ name }) => name) };
}

/** The runs of GitHub that these checks are part of. */
export function runsOf(checks: Check[]): number[] {
	const runs = checks.map(({ name, link }) => {
		const run = runIn(link);
		if (!run) throw new Error(`The check "${name}" of the pull request to main failed, and it can not be run again: ${link} is not a run of GitHub.`);
		return Number(run);
	});
	return [...new Set(runs)];
}

export const failedText = (failed: string[], link: string) =>
	`The pull request to main can not be merged: ${failed.map((name) => `"${name}"`).join(", ")} failed, also when it was run again.\n${link}`;
