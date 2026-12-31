// What oktopush reads from git. The repository is never written to: the
// snapshots of the working tree go to an object store and an index of our own.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, statSync, utimesSync } from "node:fs";
import { join, resolve } from "node:path";
import { CannotRun } from "./types";

const TIME_LIMIT_MS = 2 * 60 * 1000;

export function git(args: string[], env: Record<string, string> = {}): string {
  const r = spawnSync("git", args, { env: { ...process.env, ...env }, encoding: "utf8", timeout: TIME_LIMIT_MS, maxBuffer: 256 * 1024 * 1024 });
  if (r.status !== 0) throw new CannotRun(`git ${args[0]}: ${(r.error?.message ?? r.stderr).trim()}`);
  return r.stdout;
}

export class Snapshots {
  private readonly env: Record<string, string>;

  constructor(dir: string) {
    const objects = join(dir, "objects");
    mkdirSync(objects, { recursive: true });
    this.env = {
      GIT_OBJECT_DIRECTORY: objects,
      GIT_ALTERNATE_OBJECT_DIRECTORIES: resolve(git(["rev-parse", "--git-path", "objects"]).trim()),
      GIT_INDEX_FILE: join(dir, "index"),
    };
  }

  /** The working tree as it is now, with uncommitted and new files, as a git tree. */
  take(): string {
    const index = resolve(git(["rev-parse", "--git-path", "index"]).trim());
    if (existsSync(index)) {
      const copy = this.env.GIT_INDEX_FILE!;
      copyFileSync(index, copy);
      // git reads a file again when it is as new as the index. A copy that looks newer hides an edit made in the same moment.
      const written = Math.floor(statSync(index).mtimeMs / 1000);
      utimesSync(copy, written, written);
    }
    git(["add", "--all"], this.env);
    return git(["write-tree"], this.env).trim();
  }

  /** The change between two trees. The options keep the user's git config out of it. */
  change(from: string, to: string): Change {
    const diff = ["-c", "core.quotePath=false", "diff", "--ignore-submodules=none", "--no-renames"];
    return {
      files: git([...diff, "--name-only", "-z", from, to], this.env).split("\0").filter(Boolean),
      diff: git([...diff, "--no-ext-diff", "--no-textconv", "--no-color", "--src-prefix=a/", "--dst-prefix=b/", from, to], this.env),
    };
  }
}

export interface Change {
  files: string[];
  diff: string;
}

/** Lines added or changed, per file. A place where lines were only removed counts with the line after it. */
export function changedLines(diff: string): Map<string, Set<number>> {
  const files = new Map<string, Set<number>>();
  let lines: Set<number> | undefined;
  let next = 0;
  // Lines of the current hunk still to come, so that a changed line that looks like a header is not read as one.
  let before = 0;
  let after = 0;
  for (const text of diff.split("\n")) {
    if (before > 0 || after > 0) {
      if (text.startsWith("+")) {
        lines?.add(next++);
        after--;
      } else if (text.startsWith("-")) {
        lines?.add(next);
        before--;
      } else if (!text.startsWith("\\")) {
        next++;
        before--;
        after--;
      }
      continue;
    }
    const hunk = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text);
    if (hunk) {
      before = Number(hunk[1] ?? 1);
      next = Number(hunk[2]);
      after = Number(hunk[3] ?? 1);
    } else if (text.startsWith("+++ ")) {
      lines = new Set();
      // git ends a name that has a space in it with a tab.
      if (text.startsWith("+++ b/")) files.set(text.slice(6).replace(/\t$/, ""), lines);
    }
  }
  return files;
}
