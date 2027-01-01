// The git side of a ticket: putting it in `dev`, and the branch of a feature from before there was a `dev`.
import * as fs from "node:fs";
import * as path from "node:path";
import { command } from "./github.ts";
import { ALL_CHANGES, folderName, wrongCommit } from "./rules.ts";

/** Every ticket starts from it and goes into it. */
export const DEV = "origin/dev";

/** It is made when the first ticket starts. */
export const hasDev = async (repo: string) => !!(await command("git", ["branch", "-r", "--list", DEV], repo));

export type Merged = { dev: string; commit: string; collided?: undefined } | { dev: string; commit?: undefined; collided: string[] };

/** The commit is on no branch, so nothing starts from it before it is tested. When the two collide, the files that collide are given. */
export async function mergeWithDev(repo: string, branch: string, message: string): Promise<Merged> {
	const git = (...args: string[]) => command("git", args, repo);
	const dev = await git("rev-parse", DEV);
	try {
		const tree = await git("merge-tree", "--write-tree", "--name-only", "--no-messages", dev, branch);
		return { dev, commit: await git("commit-tree", "-S", tree, "-p", dev, "-p", branch, "-m", message) };
	} catch (error) {
		// It gives 1 only when they collide, and then the files come after the tree.
		const { code, stdout } = error as { code?: number; stdout?: string };
		const [, ...collided] = code === 1 ? stdout!.trim().split("\n") : [];
		if (!collided.length) throw error;
		return { dev, collided };
	}
}

/** The branch of a feature is found by its number, the title can change. */
async function featureBranch(repo: string, number: number, title: string): Promise<string> {
	const found = await command("git", ["branch", "--list", `feature/${number}-*`, "--format=%(refname:short)"], repo);
	if (found) return found;
	const branch = `feature/${folderName(number, title)}`;
	await command("git", ["branch", "-q", "--no-track", branch, "origin/main"], repo);
	return branch;
}

export async function startOfTicket(repo: string, { feature, featureTitle }: { feature?: number; featureTitle?: string }): Promise<string> {
	return feature ? featureBranch(repo, feature, featureTitle!) : "origin/main";
}

export async function featureTree(repo: string, trees: string, branch: string): Promise<string> {
	const tree = path.join(trees, branch.replace("/", "-"));
	if (!fs.existsSync(tree)) await command("git", ["worktree", "add", "-q", tree, branch], repo);
	// A merge that was cut off leaves the worktree beside the branch.
	await command("git", ["checkout", "-q", branch], tree);
	return tree;
}

/**
 * Merges beside the branch of the feature, so that nothing starts from it before it is tested. `keep` or `takeOut` ends it.
 * When the two collide, the files that collide are given, and nothing is left to end.
 */
export async function putIn(tree: string, feature: string, branch: string, message: string): Promise<string[]> {
	const git = (...args: string[]) => command("git", args, tree);
	await git("checkout", "-q", "--detach", feature);
	try {
		await git("merge", "-q", "--no-ff", "-m", message, branch);
	} catch (error) {
		const collided = (await git("diff", "--name-only", "--diff-filter=U")).split("\n").filter(Boolean);
		if (!collided.length) throw error;
		await git("merge", "--abort");
		await git("checkout", "-q", feature);
		return collided;
	}
	return [];
}

export async function keep(tree: string, feature: string, commit = "HEAD"): Promise<void> {
	await command("git", ["checkout", "-q", "-B", feature, commit], tree);
}

export async function takeOut(tree: string, feature: string): Promise<void> {
	await command("git", ["checkout", "-q", "--force", feature], tree);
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
