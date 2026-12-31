// What an agent of the ticket tools can not run. It helps one that forgot, it does not hold one that wants to get around it.
import * as path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const NO_GH = 'Use the ticket tools. What needs the real board goes in "To try"';
const NO_PUSH = "Commit, a script pushes it";
const NO_SCREEN = "Use `hidden <command>`";

/** Quoted text stays one word, so a search for one of the commands is not that command. */
function commandsIn(script: string): string[][] {
	// A here-document is text for a file or a program, only a shell runs it.
	const code = script.replace(/(?<!<)<<(?!<)-?[ \t]*(["']?)\\?([\w-]+)\1(.*)\n((?:[\s\S]*?\n)??)[ \t]*\2(?=\n|$)/g, (_all, _quote, _end, rest, text, at) =>
		/(?:^|[\s;&|(/])(?:ba|z)?sh(?:[ \t]+-\S+)*[ \t]*$/.test(script.slice(0, at)) ? `${rest}\n${text}` : rest,
	);
	const parts = code.match(/\\[\s\S]|'[^']*'|"(?:\\[\s\S]|[^"\\])*"|(?<![^\s;&|()])#.*|&>+|\d*[<>]+[&|]?|[;&|()`\n]|[ \t]+|[^\\'" \t;&|()<>`\n]+|./g) ?? [];
	const commands: string[][] = [[]];
	let word: string | undefined;
	let isRedirect = false;
	let depth = 0;
	const endWord = () => {
		if (word === undefined) return;
		if (!isRedirect) commands.at(-1)!.push(word);
		isRedirect = false;
		word = undefined;
	};
	for (const part of parts) {
		if (/^[;&|()`\n]$/.test(part)) {
			endWord();
			isRedirect = false;
			if (part === "(") depth++;
			// Without an opening one it ends a pattern of `case`.
			else if (part === ")" && --depth < 0) {
				depth = 0;
				commands.pop();
			}
			commands.push([]);
		} else if (/^(&>+|\d*[<>]+[&|]?)$/.test(part)) {
			endWord();
			isRedirect = true;
		} else if (/^([ \t]+|\\\n|#.*)$/.test(part)) endWord();
		else if (part.length > 1 && part.startsWith('"')) {
			const text = part.slice(1, -1);
			// The shell runs these also between double quotes.
			for (const [, inner, ticks] of text.matchAll(/(?<!\\)(?:\$\(([^)]*)\)|`([^`]*)`)/g)) commands.unshift(...commandsIn(inner ?? ticks));
			word = (word ?? "") + text.replace(/\\(["\\$`])/g, "$1");
		} else if (part.length > 1 && part.startsWith("'")) word = (word ?? "") + part.slice(1, -1);
		else word = (word ?? "") + (part.startsWith("\\") ? part.slice(1) : part);
	}
	endWord();
	return commands;
}

/** Words in front of a command that runs it. */
const IN_FRONT = ["if", "then", "else", "elif", "do", "while", "until", "!", "{", "time", "env", "nohup", "exec", "command", "sudo", "setsid", "nice", "stdbuf", "xargs", "timeout"];
const OPTIONS_WITH_VALUE = ["-u", "-s", "-k", "-n", "-I"];

function withoutFront(words: string[]): string[] {
	let at = 0;
	while (at < words.length) {
		const word = words[at];
		if (/^\w+=/.test(word)) at++;
		else if (IN_FRONT.includes(word)) {
			// `command -v gh` only looks for it.
			if (word === "command" && /^-[vV]$/.test(words[at + 1])) return [];
			at++;
			while (words[at]?.startsWith("-")) at += OPTIONS_WITH_VALUE.includes(words[at]) ? 2 : 1;
			if (word === "timeout") at++;
		} else break;
	}
	return words.slice(at);
}

function isPush(args: string[]): boolean {
	let at = 0;
	while (args[at]?.startsWith("-")) at += ["-C", "-c", "--git-dir", "--work-tree"].includes(args[at]) ? 2 : 1;
	return args[at] === "push";
}

function runsTerminal(args: string[]): boolean {
	const own = (args.includes("--") ? args.slice(0, args.indexOf("--")) : args).flatMap((arg) => arg.split("="));
	const [command] = own.filter((arg) => !/^[-+]/.test(arg));
	if ((command !== "run" && command !== "r") || own.includes("--example")) return false;
	const named = own.findIndex((arg) => ["-p", "--package", "--bin"].includes(arg));
	return named < 0 || own[named + 1] === "terminal";
}

function stoppedCommand(words: string[], isHidden: boolean): string | undefined {
	const [program, ...args] = withoutFront(words);
	if (program === undefined) return;
	const name = path.basename(program);
	if (name === "gh") return NO_GH;
	if (name === "git" && isPush(args)) return NO_PUSH;
	if (name === "hidden") return stoppedCommand(args, true);
	if (name === "devenv" && args.includes("shell")) {
		const rest = args.slice(args.indexOf("shell") + 1);
		return stoppedCommand(rest.slice(rest.findIndex((arg) => arg === "--" || !arg.startsWith("-"))), isHidden);
	}
	if (name === "--") return stoppedCommand(args, isHidden);
	if (["bash", "sh", "zsh"].includes(name)) {
		const flag = args.findIndex((arg) => /^-\w*c$/.test(arg));
		if (flag >= 0) return stopped(args[flag + 1] ?? "", isHidden);
	}
	if (name === "eval") return stopped(args.join(" "), isHidden);
	if (isHidden) return;
	if (name === "start" || name === "terminal" || (name === "cargo" && runsTerminal(args))) return NO_SCREEN;
}

/** What to do instead, when the script has a command that an agent can not run. */
export function stopped(script: string, isHidden = false): string | undefined {
	for (const words of commandsIn(script)) {
		const reason = stoppedCommand(words, isHidden);
		if (reason) return reason;
	}
}

/** A script of codemode calls bash through here as well. */
export function stopCommands(pi: ExtensionAPI): void {
	pi.on("tool_call", async ({ toolName, input }) => {
		if (toolName !== "bash") return;
		const reason = stopped(String(input.command));
		if (reason) return { block: true, reason };
	});
}
