// The log of one branch: every finding, answer and verdict, in the order they
// happened. Lines are only ever added. The reviewer reads it in every later
// run, so that a settled question stays settled.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import type { Answered } from "./harness";
import { CannotRun, parse, type Finding, type Status } from "./types";

export type Entry =
  | { type: "scope"; run: number; adds: string; leaves: string }
  | ({ type: "run"; run: number; tree: string } & Answered)
  | ({ type: "finding"; run: number; id: string } & Finding)
  | { type: "answer"; run: number; id: string; reason: string }
  | { type: "verdict"; run: number; id: string; status: Status; why: string }
  /** What the reviewer would have reported again if the log had not settled it. */
  | { type: "left_out"; run: number; id: string; candidate: string };

const VERDICT: Record<Status, string> = { open: "kept open", resolved: "resolved", dropped: "dropped", left: "left for a person" };

export class Log {
  constructor(private readonly file: string) {}

  add(...entries: Entry[]): void {
    const at = new Date().toISOString();
    appendFileSync(this.file, entries.map((e) => `${JSON.stringify({ at, ...e })}\n`).join(""));
  }

  entries(): Entry[] {
    if (!existsSync(this.file)) return [];
    return readFileSync(this.file, "utf8").split("\n").flatMap((line, i): Entry[] => {
      if (!line) return [];
      const entry = parse(line);
      // A run that was stopped while it wrote. A person decides what to do with the rest of the line.
      if (!entry) throw new CannotRun(`line ${i + 1} of ${this.file} cannot be read. Remove that line and run again`);
      return [entry];
    });
  }

  /** The note that counts: the last one written before the first run. */
  scope() {
    return this.entries().findLast((e) => e.type === "scope" && e.run === 0) as Extract<Entry, { type: "scope" }> | undefined;
  }

  /** The log as the reviewer reads it: the scope note, then one paragraph for each finding. */
  text(): string {
    const entries = this.entries();
    const paragraphs: string[] = [];
    const scope = this.scope();
    if (scope) {
      paragraphs.push([
        "SCOPE NOTE, written by the author before the first run",
        `    newly does: ${scope.adds}`,
        `    leaves alone: ${scope.leaves}`,
      ].join("\n"));
    }
    for (const f of entries) {
      if (f.type !== "finding") continue;
      const lines = [`${f.id}  ${f.path}:${f.line}  ${f.severity}  (run ${f.run})`, `    ${f.message}`, `    proposed fix: ${f.fix}`];
      for (const e of entries) {
        if (e.type === "answer" && e.id === f.id) lines.push(`    after run ${e.run} the author refused: ${e.reason}`);
        if (e.type === "verdict" && e.id === f.id) lines.push(`    run ${e.run}: ${VERDICT[e.status]}: ${e.why}`);
      }
      paragraphs.push(lines.join("\n"));
    }
    return paragraphs.join("\n\n");
  }
}
