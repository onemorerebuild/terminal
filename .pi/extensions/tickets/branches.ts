// The git side of a ticket: checking its commits, and putting it in `dev`.
import { command } from "./github.ts";
import { ALL_CHANGES, wrongCommit } from "./rules.ts";

/** Every ticket starts from it and goes into it. */
export const DEV = "origin/dev";
export const MAIN = "origin/main";

/** It is made when the first ticket starts. */
export const hasDev = async (repo: string) => !!(await command("git", ["branch", "-r", "--list", DEV], repo));

/** What the two are together, or the files in which they collide. */
async function mergedTree(repo: string, one: string, other: string): Promise<{ tree: string; collided?: undefined } | { tree?: undefined; collided: string[] }> {
	try {
		return { tree: await command("git", ["merge-tree", "--write-tree", "--name-only", "--no-messages", one, other], repo) };
	} catch (error) {
		// It gives 1 only when they collide, and then the files come after the tree.
		const { code, stdout } = error as { code?: number; stdout?: string };
		const [, ...collided] = code === 1 ? stdout!.trim().split("\n") : [];
		if (!collided.length) throw error;
		return { collided };
	}
}

export const collisions = async (repo: string, one: string, other: string): Promise<string[]> => (await mergedTree(repo, one, other)).collided ?? [];

/** The first commit of `dev` after this one that goes together with `main`. */
export async function nextWithoutCollision(repo: string, commit: string): Promise<string | undefined> {
	const later = (await command("git", ["rev-list", "--first-parent", "--reverse", `${commit}..${DEV}`], repo)).split("\n").filter(Boolean);
	for (const next of later) if (!(await collisions(repo, MAIN, next)).length) return next;
}

export type Merged = { dev: string; commit: string; collided?: undefined } | { dev: string; commit?: undefined; collided: string[] };

/** The commit is on no branch, so nothing starts from it before it is tested. When the two collide, the files that collide are given. */
export async function mergeWithDev(repo: string, branch: string, message: string): Promise<Merged> {
	const git = (...args: string[]) => command("git", args, repo);
	const dev = await git("rev-parse", DEV);
	const { tree, collided } = await mergedTree(repo, dev, branch);
	if (collided) return { dev, collided };
	return { dev, commit: await git("commit-tree", "-S", tree, "-p", dev, "-p", branch, "-m", message) };
}

/** A reviewer only judges. When it changed the files or the commits, that is put back and this gives true. */
export async function changedBy(tree: string, work: () => Promise<void>): Promise<boolean> {
	const git = (...args: string[]) => command("git", args, tree);
	const state = async () => [await git("rev-parse", "--abbrev-ref", "HEAD"), await git("rev-parse", "HEAD"), await git("status", "--porcelain")];
	const [branch, head, files] = await state();
	let changed = false;
	try {
		await work();
	} finally {
		changed = (await state()).join("\n") !== [branch, head, files].join("\n");
		if (changed) {
			await git("checkout", "-q", "--force", branch);
			await git("reset", "-q", "--hard", head);
			await git("clean", "-q", "-fd");
		}
	}
	return changed;
}

/** Gives every reason to refuse a commit, with what to do. */
export async function wrongInCommit(repo: string, commit: string, email: string): Promise<string[]> {
	const show = (format: string, ...args: string[]) => command("git", ["log", "-1", "--no-show-signature", `--format=${format}`, ...args, commit], repo);
	return wrongCommit(
		{
			message: await show("%B"),
			signature: await show("%G? %GS"),
			isMerge: (await show("%P")).includes(" "),
			diff: await show("", ...ALL_CHANGES),
		},
		email,
	);
}

/** What has to be true of the work of a builder before it goes further. Gives what is wrong, with what to do. */
export async function wrongWork(tree: string, start: string, email: string): Promise<string[]> {
	const git = (...args: string[]) => command("git", args, tree);
	const wrong = (await git("status", "--porcelain")) ? ["There are changes without a commit. Commit what belongs to the ticket, and take out the rest."] : [];
	const commits = (await git("rev-list", "--reverse", `${start}..HEAD`, "^origin/main")).split("\n").filter(Boolean);
	if (!commits.length) wrong.push("There is no commit. Commit what you made for the ticket.");
	// Not by its name: that can have the path of a home folder, and this is told on GitHub.
	for (const commit of commits) wrong.push(...(await wrongInCommit(tree, commit, email)).map((why) => `Commit ${commit.slice(0, 7)}: ${why}`));
	return wrong;
}
