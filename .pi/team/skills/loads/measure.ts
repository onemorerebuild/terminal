// Replays each ticket through the rules of skill-triggers and prints which skills load.
// Run from the root of the repository: node .pi/team/skills/loads/measure.ts
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const here = import.meta.dirname;
const root = resolve(here, "../../../..");
const teamSettings = JSON.parse(readFileSync(join(root, ".pi/team/settings.json"), "utf8"));
const triggers = resolve(
	(teamSettings.skill_triggers as string).replace(/^~(?=\/)/, homedir()),
);
const modules = async (name: string) => import(pathToFileURL(join(triggers, "src", name)).href);

const { Router } = await modules("router.ts");
const { Skills } = await modules("skills.ts");
const { readSettings } = await modules("settings.ts");

const unquote = (value: string) => value.replace(/^(["'])(.*)\1$/, "$2");

function parseYaml(block: string): Record<string, unknown> {
	const fields: Record<string, unknown> = {};
	const lines = block.split("\n");
	for (let i = 0; i < lines.length; i++) {
		const field = /^([\w-]+):\s*(.*)$/.exec(lines[i]);
		if (!field) continue;
		const [, key, value] = field;
		const indented: string[] = [];
		while (i + 1 < lines.length && /^\s+/.test(lines[i + 1])) indented.push(lines[++i].trim());
		if (value === ">") fields[key] = indented.join(" ");
		else if (value === "") fields[key] = indented.map((item) => unquote(item.replace(/^- /, "")));
		else if (value.startsWith("[")) fields[key] = value.slice(1, -1).split(",").map((item) => unquote(item.trim())).filter(Boolean);
		else fields[key] = unquote(value);
	}
	return fields;
}

export function parseFrontmatter(text: string): { frontmatter: Record<string, unknown>; body: string } {
	const match = /^---\n([\s\S]*?)\n---\n?/.exec(text);
	if (!match) return { frontmatter: {}, body: text };
	return { frontmatter: parseYaml(match[1]), body: text.slice(match[0].length) };
}

const skillsDir = join(root, ".pi/team/skills");
const refs = readdirSync(skillsDir)
	.filter((name) => existsSync(join(skillsDir, name, "SKILL.md")))
	.sort()
	.map((name) => {
		const filePath = join(skillsDir, name, "SKILL.md");
		const { frontmatter } = parseFrontmatter(readFileSync(filePath, "utf8"));
		return { name: String(frontmatter.name), description: String(frontmatter.description ?? ""), filePath, baseDir: join(skillsDir, name) };
	});

const settings = readSettings({});
const fixtures: Array<{ ticket: number; text: string; reads: string[]; expected: string[] }> = JSON.parse(
	readFileSync(join(here, "tickets.json"), "utf8"),
);
const nothingInContext = () => new Set<string>();

// One session per ticket: the prompt first, then each file the agent reads, as pi's triggers see them.
async function loadsOf(text: string, reads: string[]): Promise<string[]> {
	const router = new Router(new Skills(parseFrontmatter));
	router.update(refs, root, settings, (_name: string, frontmatter: string) => ({ mode: frontmatter, from: "frontmatter" }));
	const loads: string[] = [];
	const took = (hit: { details: { skills: Array<{ name: string }> } } | undefined) =>
		hit && loads.push(...hit.details.skills.map((skill) => skill.name));
	took(await router.byRelevance(text, "prompt", nothingInContext));
	for (const file of reads) {
		took(router.byPath([file], root, false, nothingInContext));
		took(await router.byRelevance(readFileSync(join(root, file), "utf8"), "files", nothingInContext, file));
	}
	return loads;
}

const rows: string[] = ["| Ticket | Should load | Did load | Result |", "| --- | --- | --- | --- |"];
let right = 0;
for (const fixture of fixtures) {
	const text = readFileSync(join(here, "texts", fixture.text), "utf8");
	const loads = await loadsOf(text, fixture.reads);
	const did = [...new Set(loads)].sort();
	const should = [...fixture.expected].sort();
	const missing = should.filter((name) => !did.includes(name));
	const extra = did.filter((name) => !should.includes(name));
	const twice = loads.length !== did.length;
	const problems = [
		...missing.map((name) => `missing ${name}`),
		...extra.map((name) => `extra ${name}`),
		...(twice ? ["loaded twice"] : []),
	];
	if (problems.length === 0) right++;
	rows.push(`| ${fixture.ticket} | ${should.join(", ") || "none"} | ${did.join(", ") || "none"} | ${problems.join("; ") || "ok"} |`);
}
rows.push("", `${right} of ${fixtures.length} tickets as written down.`);
console.log(rows.join("\n"));
