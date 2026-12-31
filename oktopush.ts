#!/usr/bin/env -S bun --no-env-file --config=/dev/null
// oktopush: a review of the branch on this machine, before it is pushed.
//
//   oktopush scope "<what the branch newly does>" "<what it leaves alone>"
//   oktopush [--harness codex|claude] [--model <name>] [--effort <level>] [--base origin/main] [--json]
//   oktopush answer <id> "<reason>"
//   oktopush use [codex|claude [--model <name>] [--effort <level>]] | --reset
//
// The options in the first line: bun would otherwise take a `.env` and a
// `bunfig.toml` from the repository, and a branch could choose its reviewer.
//
// Exit 0 is PASS, 1 is FAIL, 2 is "could not run", which is never a pass.
// README.md in this folder says what it finds, what it misses and how to use it.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { choose, reset, save, savedFile, SETTINGS, type Choice, type Options } from "./lib/choice";
import { git, Snapshots } from "./lib/git";
import { Log } from "./lib/log";
import { describe, firstRun, laterRun, MAX_DIFF, type Outcome } from "./lib/review";
import { HARNESSES, type Harness } from "./lib/harness";
import { CannotRun, NAME, replaceFile, type State } from "./lib/types";
import { homepage } from "./package.json";

const USAGE = `usage:
  ${NAME} scope "<what the branch newly does>" "<what it leaves alone>"
  ${NAME} [--harness codex|claude] [--model <name>] [--effort <level>] [--base <ref>] [--json]
  ${NAME} answer <id> "<reason>"
  ${NAME} use codex|claude [--model <name>] [--effort <level>]   saves the choice for you on this machine
  ${NAME} use            shows what is in effect
  ${NAME} use --reset    goes back to the defaults`;

const NEEDS_SCOPE = `${NAME} needs a scope note before the first run:
  ${NAME} scope "<what the branch newly does>" "<what it leaves alone>"
It goes into the log of this branch before any finding is known. A later answer such as "out of scope" is compared with it.`;

const HOW_TO_ANSWER = `The fixes are proposals. If a failure is wrong, answer it: ${NAME} answer <id> "<reason>". Say what speaks against the fix: its cost, what it breaks, the rule that forbids it, or who has to decide. A second answer to the same failure ends it.`;

/** What is kept between runs: one folder for each branch, inside the git folder. */
class Store {
  readonly dir: string;
  readonly log: Log;
  private readonly file: string;

  constructor() {
    const branch = git(["branch", "--show-current"]).trim();
    if (!branch) throw new CannotRun("no branch is checked out");
    this.dir = join(git(["rev-parse", "--absolute-git-dir"]).trim(), NAME, encodeURIComponent(branch));
    mkdirSync(this.dir, { recursive: true });
    this.file = join(this.dir, "state.json");
    this.log = new Log(join(this.dir, "log.jsonl"));
  }

  /** The last run, with the answers given since. They are only in the log: an agent can give several at the same moment, and each one adds its line. */
  read(): State | undefined {
    if (!existsSync(this.file)) return undefined;
    const state: State = JSON.parse(readFileSync(this.file, "utf8"));
    for (const e of this.log.entries()) {
      if (e.type !== "answer" || e.run !== state.runs) continue;
      const failure = state.failures.find((f) => f.id === e.id && f.status === "open");
      if (failure) failure.answer = e.reason;
    }
    return state;
  }

  write(state: State): void {
    replaceFile(this.file, state);
  }
}

function scope(store: Store, adds = "", leaves = ""): number {
  if (!adds.trim() || !leaves.trim()) throw new CannotRun(`a scope note has two parts\n${USAGE}`);
  const run = store.read()?.runs ?? 0;
  store.log.add({ type: "scope", run, adds, leaves });
  console.log(run === 0 ? "Scope note logged. Now run the check." : "Scope note logged. The one from before the first run still counts.");
  return 0;
}

function answer(store: Store, id = "", reason = ""): number {
  const state = store.read();
  const failure = state?.failures.find((f) => f.id === id && f.status === "open");
  if (!state || !failure) throw new CannotRun(`no open failure with the id "${id}"`);
  if (!reason.trim()) throw new CannotRun(`an answer needs a reason\n${USAGE}`);
  store.log.add({ type: "answer", run: state.runs, id, reason });
  console.log(`${id}: answer noted. The next run judges it.`);
  return 0;
}

/** The choice of the user of this machine. It needs no repository. */
function use([name, ...more]: string[], options: Options, back = false): number {
  const { harness: asOption, ...settings } = options;
  const given = Object.values(settings).some(Boolean);
  if (more.length > 0 || asOption || (back && (name || given)) || (!name && given)) throw new CannotRun(USAGE);
  if (back) reset();
  if (name) save(name, settings);
  const chosen = choose({});
  for (const what of ["harness", ...SETTINGS] as const) console.log(`${what.padEnd(7)}  ${chosen[what].value}  (${chosen[what].from})`);
  console.log(`An option counts first, then the environment, then what is saved in ${savedFile()}`);
  return 0;
}

function check(store: Store, base: string, chosen: Choice): Outcome {
  if (!store.log.scope()) throw new CannotRun(NEEDS_SCOPE);
  const last = store.read();
  const name = chosen.harness.value;
  const by: Harness = { ...HARNESSES[name], name, model: chosen.model.value, effort: chosen.effort.value };
  const snapshots = new Snapshots(store.dir);
  const from = git(["merge-base", base, "HEAD"]).trim();
  const tree = snapshots.take();
  const whole = snapshots.change(from, tree);
  const open = last?.failures.filter((f) => f.status === "open") ?? [];
  if (!whole.diff.trim() && open.length === 0) throw new CannotRun(`nothing is changed against ${base}`);
  // With another base the same lines stand on other code, so the whole change is read again.
  const moved = last !== undefined && last.base !== from;
  const change = !last || moved ? whole : snapshots.change(last.tree, tree);
  // A harness without a shell gets both in every run.
  const longest = Math.max(change.diff.length, by.shell ? 0 : whole.diff.length);
  if (longest > MAX_DIFF) throw new CannotRun(`the change is too large: ${longest} characters, the limit is ${MAX_DIFF}`);
  if (last && !moved && !change.diff.trim() && !open.some((f) => f.answer)) {
    return { state: last, suggestions: [], entries: [] };
  }

  const outcome = last ? laterRun(last, from, tree, whole, change, store.log, by) : firstRun(from, tree, change, by);
  // The reviewer read the files while it worked, not the snapshot.
  if (snapshots.take() !== tree) throw new CannotRun("files changed while the check was running");
  if (JSON.stringify(store.read()) !== JSON.stringify(last)) throw new CannotRun(`another ${NAME} wrote to this branch's log while the check was running`);
  // The state first: if this stops in between, the log misses a run. The other way round the next run would give the same ids again.
  store.write(outcome.state);
  store.log.add(...outcome.entries);
  return outcome;
}

const failed = ({ state }: Outcome) => state.failures.some((f) => f.status === "open");

/** For a program that calls oktopush. The person's text below says the same. */
function printJson(outcome: Outcome): void {
  const { state, suggestions, by } = outcome;
  console.log(JSON.stringify({
    verdict: failed(outcome) ? "FAIL" : "PASS",
    run: state.runs,
    harness: by?.harness ?? null, model: by?.model ?? null, effort: by?.effort ?? null, tokens: by?.tokens ?? null,
    findings: state.failures.map(({ id, status, severity, path, line, message, fix, test, run, why, authorReason }) => (
      { id, status, severity, path, line, message, fix, test, run, why, author_reason: authorReason })),
    suggestions: suggestions.map(({ severity, path, line, message }) => ({ severity, path, line, message })),
  }, null, 1));
}

function print({ state, suggestions, by }: Outcome, folder: string): void {
  if (!by) console.log(`Nothing changed since the last run, so nobody was asked. To start over, also with another harness, delete ${folder}`);
  const having = (status: string) => state.failures.filter((f) => f.status === status);
  // A person who reads the list has not seen the ids.
  const noIds = (s = "") => s.replace(/\bF\d+\b/g, (id) => {
    const f = state.failures.find((x) => x.id === id);
    return f ? `the finding at ${f.path}:${f.line}` : id;
  });
  for (const f of state.failures) {
    if (f.closed === state.runs) console.log(`${f.id}  ${f.path}:${f.line}  ${f.status === "left" ? "left for a person" : `${f.status}: ${f.why}`}`);
  }
  const open = having("open");
  for (const f of open) console.log(`${state.runs > 1 && f.run === state.runs ? "NEW " : ""}${describe(f)}`);
  for (const f of suggestions) {
    const kind = f.severity === "suggestion" ? "suggestion" : `${f.severity} away from what changed since the last run`;
    console.log(`${kind} (does not fail)  ${f.path}:${f.line}\n    ${f.message}`);
  }
  if (open.length > 0) console.log(`\n${HOW_TO_ANSWER}`);
  const left = having("left");
  if (left.length > 0) console.log("\nLeft for a person (does not fail, belongs in the pull request text):");
  for (const f of left) {
    console.log(`- ${f.path}:${f.line}: ${noIds(f.why)}\n  Author: ${noIds(f.authorReason)}\n  First reported as: ${noIds(f.message)}`);
  }
  const counts = `${open.length} open, ${having("resolved").length} resolved, ${having("dropped").length} dropped, ${left.length} left for a person`;
  if (by) console.log(`\nHarness ${by.harness}: ${by.model}, effort ${by.effort}`);
  console.log(`${by ? "" : "\n"}${open.length > 0 ? "FAIL" : "PASS"} ${counts} (run ${state.runs})`);
}

function main(): number {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      base: { type: "string", default: "origin/main" },
      harness: { type: "string" },
      model: { type: "string" },
      effort: { type: "string" },
      json: { type: "boolean" },
      reset: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help) {
    console.log(`${USAGE}\n\n${NAME} checks before the push. OKtoMerge reviews the pull request after it: ${homepage}`);
    return 0;
  }
  const [command, ...rest] = positionals;
  const { harness: name, model, effort } = values;
  if ([name, model, effort].includes("")) throw new CannotRun(`an option is empty\n${USAGE}`);
  if (command === "use") return use(rest, { harness: name, model, effort }, values.reset);
  if (rest.length > 2 || values.reset || (command && command !== "scope" && command !== "answer")) throw new CannotRun(USAGE);
  process.chdir(git(["rev-parse", "--show-toplevel"]).trim());
  const store = new Store();
  if (command === "scope") return scope(store, ...rest);
  if (command === "answer") return answer(store, ...rest);
  const outcome = check(store, values.base, choose({ harness: name, model, effort }));
  if (values.json) printJson(outcome);
  else print(outcome, store.dir);
  return failed(outcome) ? 1 : 0;
}

try {
  process.exitCode = main();
} catch (e) {
  const why = e instanceof Error ? e.message : String(e);
  console.log(process.argv.includes("--json") ? JSON.stringify({ verdict: "COULD_NOT_RUN", why }) : `${NAME} could not run: ${why}\nNothing was checked. This is not a pass.`);
  process.exitCode = 2;
}
