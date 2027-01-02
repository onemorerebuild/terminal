// Plays GitHub in a test, with one ticket in the column `Engine`. Its git is real, in the folder `origin`.
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { project } from "../.pi/extensions/tickets/github.ts";
import { ticketTemplate } from "../.pi/extensions/tickets/templates.ts";

export const TICKET = { number: 7, title: "The cursor blinks" };
const BODY = ticketTemplate("Task").parts.filter((part) => part.neverNone).map(({ name }) => `## ${name}\n\nIt.`).join("\n\n");
const COLUMN = { name: "Engine", updatedAt: "2027-01-01T00:00:00Z" };

type Request = { branch: string; title: string; body: string; url: string };

/** What GitHub knows, in files, so that every process sees it. */
export function gitHub(home: string) {
	const file = (name: string) => path.join(home, `github-${name}`);
	const has = (name: string) => fs.existsSync(file(name));
	const add = (name: string, line: unknown) => fs.appendFileSync(file(name), `${JSON.stringify(line)}\n`);
	const linesOf = (name: string): any[] => (has(name) ? fs.readFileSync(file(name), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);
	const git = (...args: string[]) => execFileSync("git", args, { cwd: path.join(home, "origin"), encoding: "utf8" }).trim();
	return {
		git,
		/** How often the engine asked what is in the column. */
		looks: (): number => linesOf("looks").length,
		addLook: () => add("looks", "look"),
		comments: (): { author: { login: string }; body: string; createdAt: string }[] => linesOf("comments"),
		addComment: (body: string) => add("comments", { author: { login: project.agent }, body, createdAt: new Date().toISOString() }),
		requests: (): Request[] => linesOf("requests"),
		addRequest: (request: Request) => add("requests", request),
		isGreen: () => has("green"),
		letCiPass: () => add("green", true),
		isClosed: () => has("closed"),
		close: () => add("closed", true),
		/** The commit of the pull request that was merged. */
		merged: (): string | undefined => linesOf("merged")[0],
		/** The user merges the pull request, which also closes the ticket. */
		merge() {
			const { branch } = this.requests()[0];
			const head = git("rev-parse", branch);
			const author = ["-c", "user.name=GitHub", "-c", "user.email=noreply@github.com", "-c", "commit.gpgsign=false"];
			git("update-ref", "refs/heads/main", git(...author, "commit-tree", git("merge-tree", "--write-tree", "main", head), "-p", "main", "-p", head, "-m", "Merge the pull request"));
			add("merged", head);
			this.close();
		},
	};
}

function answer(home: string, args: string[]): unknown {
	const github = gitHub(home);
	const after = (flag: string) => args[args.indexOf(flag) + 1];
	const given = (name: string) => args.find((arg) => arg.startsWith(`${name}=`))?.slice(name.length + 1);
	const headOf = (branch: string) => github.git("for-each-ref", "--format=%(objectname)", `refs/heads/${branch}`);
	const state = github.isClosed() ? "CLOSED" : "OPEN";
	const projectItems = { nodes: [{ project: { number: project.board }, fieldValueByName: COLUMN }] };
	const issue = {
		...TICKET, body: BODY, state, projectItems, author: { login: project.agent }, issueType: { name: "Task" },
		labels: { nodes: [{ name: "window" }, { name: "difficulty: Light" }] },
		subIssues: { totalCount: 0 }, blockedBy: { nodes: [] }, parent: null, comments: { nodes: github.comments() },
	};
	const what = args.slice(0, 2).join(" ");
	if (what === "api user") return project.agent;
	if (args[1].endsWith(`/issues/${TICKET.number}/comments`)) return github.addComment(given("body")!);
	if (what === "api graphql" && given("number")) return { data: { repository: { issue } } };
	if (what === "api graphql" && given("filter")) {
		github.addLook();
		const nodes = github.isClosed() ? [] : [{ fieldValueByName: COLUMN, content: issue }];
		const projectV2 = { field: { options: [{ id: "1", name: COLUMN.name }] }, items: { nodes, pageInfo: { hasNextPage: false } } };
		return { data: { organization: { projectV2 }, repository: { [`t${TICKET.number}`]: issue } } };
	}
	if (what === "run list") {
		// CI only tests what was pushed.
		if (headOf(after("--branch")) !== after("--commit")) return [];
		const now = github.isGreen() ? { status: "completed", conclusion: "success" } : { status: "in_progress", conclusion: "" };
		return [{ databaseId: 1, attempt: 1, ...now }];
	}
	if (what === "pr list") {
		const merged = github.merged();
		const requests = github.requests().filter(({ branch }) => branch === after("--head"));
		return requests.map((request) => ({ ...request, state: merged ? "MERGED" : "OPEN", headRefOid: merged ?? headOf(request.branch) }));
	}
	if (what === "pr create") return github.addRequest({ branch: after("--head"), title: after("--title"), body: after("--body"), url: "https://github.test/pull/8" });
	if (what === "pr checks") {
		const required = { name: "devenv test", bucket: "pass", link: "https://github.test/actions/runs/2/job/1" };
		// A check of an app that never ends.
		const app = { name: "app", bucket: "pending", link: "https://app.test/1" };
		return args.includes("--required") ? [required] : [required, app];
	}
	if (what === "issue close") return github.close();
	throw new Error(`Not played: gh ${args.join(" ")}`);
}

if (import.meta.main) {
	const said = answer(process.env.HOME!, process.argv.slice(2));
	if (said !== undefined) console.log(typeof said === "string" ? said : JSON.stringify(said));
}
