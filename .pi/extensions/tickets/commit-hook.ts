// The reference-transaction hook of git, see devenv.nix. A refused commit is not put on its branch.
import * as fs from "node:fs";
import { wrongInCommit } from "./branches.ts";
import { command, project } from "./github.ts";

const git = (...args: string[]) => command("git", args, process.cwd());

const updates = fs
	.readFileSync(0, "utf8")
	.split("\n")
	.map((line) => line.split(" "))
	.filter(([, to, ref]) => ref && !/^(0+$|ref:)/.test(to));
const newValues = (of: RegExp) => updates.filter(([, , ref]) => of.test(ref)).map(([, to]) => to);
const made = newValues(/^(HEAD$|refs\/heads\/)/);
// A fetch can move a remote branch and our own together, those commits are not made here.
const fetched = newValues(/^refs\/remotes\//);

// What a branch already has is not checked again, such as a merge of GitHub that is fetched.
const commits = made.length ? await git("rev-list", ...made, "--not", "--all", ...fetched) : "";

for (const commit of commits.split("\n").filter(Boolean)) {
	const wrong = await wrongInCommit(process.cwd(), commit, project.email);
	if (!wrong.length) continue;
	const name = await git("log", "-1", "--no-show-signature", "--format=%s", commit);
	console.error(`The commit "${name}" is refused:\n${wrong.map((why) => `- ${why}`).join("\n")}`);
	process.exitCode = 1;
}
