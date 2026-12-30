// The git side of a feature: its branch, and putting the tickets in it.
import * as fs from "node:fs";
import * as path from "node:path";
import { command } from "./github.ts";
import { folderName } from "./rules.ts";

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
	return tree;
}

/** When the two collide, the branch of the feature stays as it was, and the files that collide are given. */
export async function putIn(tree: string, branch: string, message: string): Promise<{ before: string; collided: string[] }> {
	const git = (...args: string[]) => command("git", args, tree);
	const before = await git("rev-parse", "HEAD");
	try {
		await git("merge", "-q", "--no-ff", "-m", message, branch);
	} catch (error) {
		const collided = (await git("diff", "--name-only", "--diff-filter=U")).split("\n").filter(Boolean);
		if (!collided.length) throw error;
		await git("merge", "--abort");
		return { before, collided };
	}
	return { before, collided: [] };
}

export async function takeOut(tree: string, before: string): Promise<void> {
	await command("git", ["reset", "-q", "--hard", before], tree);
}
