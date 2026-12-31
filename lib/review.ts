// The two questions to the reviewer. The first run reads the whole change.
// Later runs judge the open failures and read only what changed since.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { changedLines, type Change } from "./git";
import type { Entry, Log } from "./log";
import { ask, list, object, text, type Answered, type Harness } from "./harness";
import { CannotRun, type Failure, type Finding, type State, type Status } from "./types";

/** The largest change that is sent to the reviewer, in characters. */
export const MAX_DIFF = 600_000;

/** A new problem in a later run fails the check only this close to a changed line. */
const NEAR = 10;

const FINDINGS = list(object({
  path: text,
  line: { type: "integer" },
  severity: { type: "string", enum: ["critical", "warning", "suggestion"] },
  message: text,
  fix: text,
  test: text,
}));

const VERDICTS = list(object({
  id: text,
  status: { type: "string", enum: ["resolved", "dropped", "left", "open"] },
  ground: { type: "string", enum: ["none", "reason_false", "reason_too_thin", "other_fix"] },
  why: text,
  refuted: text,
  new_fix: text,
  author_reason: text,
}));

const LEFT_OUT = list(object({ id: text, candidate: text }));

interface Verdict {
  id: string;
  status: Status;
  ground: "none" | "reason_false" | "reason_too_thin" | "other_fix";
  why: string;
  refuted: string;
  new_fix: string;
  author_reason: string;
}

export interface Outcome {
  state: State;
  /** Worth saying, does not fail the check. */
  suggestions: Finding[];
  entries: Entry[];
  /** Missing when nobody was asked. */
  by?: Answered;
}

const prompt = (name: string) => readFileSync(join(import.meta.dirname, "..", "prompts", `${name}.md`), "utf8");
const block = (name: string, body: string) => `\n===== ${name} =====\n${body}\n===== END OF ${name} =====\n`;
const place = (f: Finding) => `${f.path}:${f.line}`;

export function describe(f: Failure): string {
  return [
    `${f.id}  ${place(f)}  ${f.severity}`,
    `    ${f.message}`,
    f.why ? `    still open: ${f.why}` : "",
    `    fix: ${f.fix}`,
    f.test ? `    test: ${f.test}` : "",
  ].filter(Boolean).join("\n");
}

/** Paths as git writes them, whatever the reviewer put in front. */
function relative(f: Finding): Finding {
  return { ...f, path: f.path.replace(`${process.cwd()}/`, "").replace(/^\.\//, "") };
}

/** Number the new failures on from the ones that are there. */
function report(state: State, found: Finding[]): Entry[] {
  return found.map((f) => {
    const id = `F${state.failures.length + 1}`;
    state.failures.push({ ...f, id, run: state.runs, status: "open", judged: 0 });
    return { type: "finding", run: state.runs, id, ...f };
  });
}

export function firstRun(base: string, tree: string, { files, diff }: Change, harness: Harness): Outcome {
  const { answer, by } = ask(
    harness,
    `${prompt("first")}${prompt("fix")}\nChanged files:\n${files.join("\n")}\n${block("DIFF", diff)}`,
    { findings: FINDINGS },
  );
  const found = (answer.findings as Finding[]).map(relative);
  const state: State = { base, runs: 1, tree, failures: [] };
  return {
    state, by,
    suggestions: found.filter((f) => f.severity === "suggestion"),
    entries: [{ type: "run", run: 1, tree, ...by }, ...report(state, found.filter((f) => f.severity !== "suggestion"))],
  };
}

/**
 * What a verdict does to an open failure. Without an answer from the author
 * only `resolved` ends it. An answer ends it unless the reviewer names one of
 * three grounds and what belongs to it, and that works once: the second
 * answer always ends it.
 */
function decide(f: Failure, v: Verdict): Status {
  if (v.status === "resolved") return "resolved";
  if (!f.answer) return "open";
  if (v.status === "dropped" || v.status === "left") return v.status;
  const holds = v.ground === "reason_too_thin" ||
    (v.ground === "reason_false" && v.refuted.trim() !== "") ||
    (v.ground === "other_fix" && v.new_fix.trim() !== "");
  return holds && f.judged === 0 ? "open" : "left";
}

/** Why an answer did not end its failure, for the author. */
function sentBack(v: Verdict): string {
  if (v.ground === "reason_false") return `Your answer rests on a false statement. ${v.why} ${v.refuted}`;
  if (v.ground === "other_fix") return `You are right about the proposed fix. There is another one: ${v.new_fix} ${v.why}`;
  return `Your answer does not say what speaks against the fix. ${v.why}`;
}

function judge(f: Failure, verdicts: Verdict[], run: number, harness: string): Entry {
  const [v, second] = verdicts.filter((x) => x.id === f.id);
  if (!v || second) throw new CannotRun(`${harness} gave ${v ? "two verdicts" : "no verdict"} on ${f.id}`);
  const status = decide(f, v);
  f.why = v.why;
  if (status === "open" && f.answer) {
    f.why = sentBack(v);
    if (v.ground === "other_fix") Object.assign(f, { fix: v.new_fix, test: "" });
  }
  if (status === "left") f.authorReason = v.author_reason || f.answer;
  if (status !== "open") f.closed = run;
  if (f.answer) {
    f.judged++;
    delete f.answer;
  }
  f.status = status;
  return { type: "verdict", run, id: f.id, status, why: f.why };
}

/** `whole` is the whole change of the branch, `change` what changed since the last run. They are the same when the base has moved. */
export function laterRun(last: State, base: string, tree: string, whole: Change, { files, diff }: Change, log: Log, harness: Harness): Outcome {
  const state: State = { ...structuredClone(last), base, tree, runs: last.runs + 1 };
  const open = state.failures.filter((f) => f.status === "open");
  const failures = open.map((f) => {
    const nth = f.judged > 0 ? "second answer, this failure ends now" : "answer";
    return f.answer ? `${describe(f)}\n    the author's ${nth}: ${f.answer}` : describe(f);
  });
  const start = harness.shell
    ? `\nThe branch starts at ${base}. \`git diff ${base}\` shows the whole change. A file that git does not track yet is not in it: all of that file is new on this branch.\n`
    : base === last.base ? block("THE WHOLE CHANGE OF THE BRANCH, READ BEFORE, ONLY TO LOOK THINGS UP", whole.diff || "nothing") : "";
  const { answer, by } = ask(
    harness,
    `${prompt("again")}${prompt("fix")}${prompt("scope")}${prompt("log")}${block("LOG OF THIS BRANCH", log.text())}` +
      block("OPEN FAILURES", failures.join("\n\n") || "none") +
      start +
      (base === last.base
        ? block("DIFF SINCE THE LAST RUN", diff || "nothing changed")
        : `\nThe base has moved since the last run, so the diff below is the whole change of the branch. Report what it breaks, also together with what is new in the base, but no problem that is in the base without this branch.\n${block("THE WHOLE CHANGE", diff || "nothing changed")}`),
    { open_failures: VERDICTS, new_findings: FINDINGS, left_out: LEFT_OUT },
  );
  const run = state.runs;
  const verdicts = answer.open_failures as Verdict[];
  const entries: Entry[] = [
    { type: "run", run, tree, ...by },
    ...(answer.left_out as { id: string; candidate: string }[]).map((x): Entry => ({ type: "left_out", run, id: x.id, candidate: x.candidate })),
    ...open.map((f) => judge(f, verdicts, run, by.harness)),
  ];
  // The rest of the branch was read before. What the reviewer notices there now is said, and fails nothing.
  // Unless the base has moved: then this was a reading of the whole change, like the first one.
  const lines = changedLines(diff);
  const counts = (f: Finding) => {
    if (base !== last.base) return true;
    const changed = [...(lines.get(f.path) ?? [])];
    // A deleted or a binary file has no lines, and one whose name git writes in quotes is not in `lines`: there every line counts.
    return changed.length > 0 ? changed.some((n) => Math.abs(n - f.line) <= NEAR) : files.includes(f.path);
  };
  const found = (answer.new_findings as Finding[]).map(relative);
  const fails = found.filter((f) => f.severity !== "suggestion" && counts(f));
  entries.push(...report(state, fails));
  return { state, by, suggestions: found.filter((f) => !fails.includes(f)), entries };
}
