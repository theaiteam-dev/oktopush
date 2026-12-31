// The command as a user calls it, in a scratch repository, with a fake `codex`
// and a fake `claude` on the PATH that give prepared answers and keep what
// they were asked.
import { afterEach, describe, expect, it, setDefaultTimeout } from "bun:test";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { changedLines } from "../lib/git";
import { MAX_DIFF } from "../lib/review";
import packageJson from "../package.json";

// Some tests start the command a dozen times, which takes longer than the default of 5 s on a busy machine.
setDefaultTimeout(30_000);

const COMMAND = join(import.meta.dir, "..", "oktopush.ts");

// Call n reads answer-n.json, or fails with the text in fail-n. The prompt goes to prompt-n, the arguments to args-n.
const FAKE_CODEX = `#!/bin/sh
cd "$(dirname "$0")"
if [ "$1" = login ]; then [ -f codex-login ] && cat codex-login >&2 || echo "Logged in using ChatGPT" >&2; [ ! -f no-login ]; exit $?; fi
if [ "$1" = sandbox ]; then [ -f no-sandbox ] && echo "bwrap: not permitted" >&2 && exit 1; exit 0; fi
n=$(($(ls | grep -c '^prompt-') + 1))
echo "$@" > args-$n
echo "$OPENAI_API_KEY$CODEX_API_KEY" > keys-$n
while [ $# -gt 0 ]; do [ "$1" = -o ] && out=$2; shift; done
cat > prompt-$n
[ -f during-$n ] && (. "$PWD/during-$n") > /dev/null
if [ -f fail-$n ]; then cat fail-$n; exit 1; fi
[ -f answer-$n.json ] && cp answer-$n.json "$out"
echo '{"type":"turn.completed","usage":{"input_tokens":100,"cached_input_tokens":60,"cache_write_input_tokens":0,"output_tokens":7}}'
exit 0
`;

// Counts its calls together with the fake codex. reply-n is the whole output, for the case that something went wrong.
const FAKE_CLAUDE = `#!/bin/sh
cd "$(dirname "$0")"
if [ "$1" = auth ]; then cat login; exit 0; fi
n=$(($(ls | grep -c '^prompt-') + 1))
echo "$@" > args-$n
env > env-$n
cat > prompt-$n
if [ -f reply-$n ]; then cat reply-$n; exit 0; fi
echo '{"is_error":false,"result":"done","permission_denials":['
[ -f denied-$n ] && cat denied-$n
echo '],"usage":{"input_tokens":5,"cache_creation_input_tokens":40,"cache_read_input_tokens":60,"output_tokens":9},'
echo '"modelUsage":{"claude-small":{"outputTokens":1},"claude-that-answered":{"outputTokens":9}},"structured_output":'
cat answer-$n.json
echo '}'
`;

const finding = (over = {}) => ({
  path: "sum.ts", line: 2, severity: "warning", message: "The sum starts at 1.", fix: "Start at 0.", test: "sum([]) is 0.", ...over,
});
const verdict = (over = {}) => ({
  id: "F1", status: "resolved", ground: "none", why: "sum.ts:2 starts at 0.", refuted: "", new_fix: "", author_reason: "", ...over,
});
const first = (...findings: object[]) => ({ findings });
const later = (open_failures: object[] = [], new_findings: object[] = []) => ({ open_failures, new_findings, left_out: [] });

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A repository with one commit on main and a branch `work` with an uncommitted change. */
function repository(...answers: unknown[]) {
  const root = mkdtempSync(join(tmpdir(), "oktopush-test-"));
  made.push(root);
  const dir = join(root, "repo");
  const fake = join(root, "bin");
  mkdirSync(dir);
  mkdirSync(fake);
  writeFileSync(join(fake, "codex"), FAKE_CODEX, { mode: 0o755 });
  writeFileSync(join(fake, "claude"), FAKE_CLAUDE, { mode: 0o755 });
  writeFileSync(join(fake, "login"), '{"loggedIn":true,"authMethod":"claude.ai"}');
  answers.forEach((a, i) => writeFileSync(join(fake, `answer-${i + 1}.json`), typeof a === "string" ? a : JSON.stringify(a)));

  const env: Record<string, string | undefined> = {
    ...process.env, OKTOPUSH_HARNESS: "codex", OKTOPUSH_MODEL: undefined, OKTOPUSH_EFFORT: undefined, XDG_CONFIG_HOME: join(root, "config"), PATH: `${fake}:${process.env.PATH}`, HOME: root, OPENAI_API_KEY: "test-key", CODEX_API_KEY: "test-key",
    GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null",
    GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.invalid", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.invalid",
  };
  const git = (...args: string[]) => {
    const r = spawnSync("git", args, { cwd: dir, env, encoding: "utf8" });
    if (r.status !== 0) throw new Error(r.stderr);
    return r.stdout.trim();
  };
  const write = (name: string, text: string) => writeFileSync(join(dir, name), text);
  const state = join(dir, ".git", "oktopush", "work");
  git("init", "-q", "-b", "main");
  write("sum.ts", "export const sum = (n: number[]) =>\n  n.reduce((a, b) => a + b, 0);\n");
  git("add", ".");
  git("commit", "-qm", "start");
  git("switch", "-qc", "work");
  write("sum.ts", "export const sum = (n: number[]) =>\n  n.reduce((a, b) => a + b, 1);\n");

  const run = (...args: string[]) => {
    const r = spawnSync(process.execPath, [COMMAND, "--base", "main", ...args], { cwd: dir, env, encoding: "utf8" });
    return { code: r.status, out: r.stdout + r.stderr };
  };
  return {
    dir, fake, env, git, write, run,
    /** With the scope note already written. */
    ready() {
      expect(run("scope", "It adds up numbers.", "It leaves the page alone.").code).toBe(0);
      return this;
    },
    asked: () => readdirSync(fake).filter((f) => f.startsWith("prompt-")).length,
    prompt: (n: number) => readFileSync(join(fake, `prompt-${n}`), "utf8"),
    args: (n: number) => readFileSync(join(fake, `args-${n}`), "utf8"),
    log: () => readFileSync(join(state, "log.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)),
    /** Shell commands while call n is running. */
    during: (n: number, script: string) => writeFileSync(join(fake, `during-${n}`), script),
    fail: (n: number, text: string) => writeFileSync(join(fake, `fail-${n}`), text),
    state: () => (existsSync(join(state, "state.json")) ? JSON.parse(readFileSync(join(state, "state.json"), "utf8")) : undefined),
  };
}

/** The same without a chosen harness. The others name codex, so that they do not depend on the default. */
function undecided(...answers: unknown[]) {
  const r = repository(...answers);
  r.env.OKTOPUSH_HARNESS = undefined;
  return r;
}

describe("the first run", () => {
  it("passes when nothing is found, and says a suggestion without failing", () => {
    const r = repository(first(finding({ severity: "suggestion", message: "A name could be shorter." }))).ready();
    const { code, out } = r.run();
    expect(out).toContain("suggestion (does not fail)  sum.ts:2\n    A name could be shorter.");
    expect(out).toContain("PASS 0 open, 0 resolved, 0 dropped, 0 left for a person (run 1)");
    expect(code).toBe(0);
  });

  it("fails on a warning, with the place, the fix and the test", () => {
    const { code, out } = repository(first(finding())).ready().run();
    expect(out).toContain("F1  sum.ts:2  warning\n    The sum starts at 1.\n    fix: Start at 0.\n    test: sum([]) is 0.");
    expect(out).toContain("FAIL 1 open");
    expect(code).toBe(1);
  });

  it("sends committed, uncommitted and new files, and leaves the repository as it was", () => {
    const r = repository(first()).ready();
    r.git("commit", "-qam", "change");
    r.write("sum.ts", "export const sum = 3;\n");
    r.write("new file.ts", "export const added = 1;\n");
    r.write(".gitignore", ".env\n");
    r.write(".env", "SECRET=1\n");
    const before = [r.git("status", "--porcelain"), r.git("count-objects")];
    r.run();
    expect(r.prompt(1)).toContain("+export const sum = 3;");
    expect(r.prompt(1)).toContain("+export const added = 1;");
    expect(r.prompt(1)).toContain("Changed files:\n.gitignore\nnew file.ts\nsum.ts\n");
    expect(r.prompt(1)).not.toContain("SECRET");
    expect([r.git("status", "--porcelain"), r.git("count-objects")]).toEqual(before);
  });

  it("sees an edit of the same size made in the same moment as the last git command", () => {
    const r = repository(first()).ready();
    const now = 1_800_000_000;
    r.git("config", "core.trustctime", "false");
    utimesSync(join(r.dir, "sum.ts"), now, now);
    r.git("commit", "-qam", "change");
    utimesSync(join(r.dir, ".git", "index"), now, now);
    r.write("sum.ts", "export const sum = (n: number[]) =>\n  n.reduce((a, b) => a + b, 8);\n");
    utimesSync(join(r.dir, "sum.ts"), now, now);
    r.run();
    expect(r.prompt(1)).toContain("a + b, 8);");
  });

  it("asks read-only, with the chosen model and effort, and never with an API key", () => {
    const r = repository(first()).ready();
    r.run("--model", "some-model", "--effort", "high");
    const args = r.args(1);
    expect(args).toContain('-m some-model -c model_reasoning_effort="high"');
    expect(args).toContain("-s read-only");
    // An AGENTS.md on the branch would otherwise be an instruction to the reviewer.
    expect(args).toContain("-c project_doc_max_bytes=0");
    expect(readFileSync(join(r.fake, "keys-1"), "utf8").trim()).toBe("");
  });
});

describe("the scope note", () => {
  it("is needed before the first run", () => {
    const r = repository(first());
    const { code, out } = r.run();
    expect(out).toContain('oktopush scope "<what the branch newly does>" "<what it leaves alone>"');
    expect(code).toBe(2);
    expect(r.asked()).toBe(0);
  });

  it("is kept from the first run and shown to later ones", () => {
    const r = repository(first(finding()), later([verdict()])).ready();
    r.run();
    r.write("sum.ts", "export const sum = 0;\n");
    r.run();
    expect(r.prompt(1)).not.toContain("It leaves the page alone.");
    expect(r.prompt(2)).toContain("newly does: It adds up numbers.\n    leaves alone: It leaves the page alone.");
  });

  it("does not count when it is written after the first run", () => {
    const r = repository(first(finding()), later([verdict()])).ready();
    r.run();
    expect(r.run("scope", "Nothing.", "Where the sum starts.").out).toContain("The one from before the first run still counts.");
    r.write("sum.ts", "export const sum = 0;\n");
    r.run();
    expect(r.prompt(2)).toContain("leaves alone: It leaves the page alone.");
    expect(r.prompt(2)).not.toContain("Where the sum starts.");
  });
});

describe("later runs", () => {
  it("read only what changed since the last run, and pass once the failure is resolved", () => {
    const r = repository(first(finding()), later([verdict()])).ready();
    r.write("other.ts", "export const other = 1;\n");
    r.run();
    r.write("sum.ts", "export const sum = (n: number[]) =>\n  n.reduce((a, b) => a + b, 0);\n");
    const { code, out } = r.run();
    expect(r.prompt(2)).toContain("-  n.reduce((a, b) => a + b, 1);");
    expect(r.prompt(2)).not.toContain("export const other");
    expect(out).toContain("F1  sum.ts:2  resolved: sum.ts:2 starts at 0.");
    expect(out).toContain("PASS 0 open, 1 resolved");
    expect(code).toBe(0);
  });

  it("fail on a new problem next to a changed line, and only mention one elsewhere, with its severity", () => {
    const r = repository(first(finding()), later([verdict()], [finding({ message: "NEAR" }), finding({ line: 90, severity: "critical", message: "FAR" })])).ready();
    r.run();
    r.write("sum.ts", "export const sum = 0;\n");
    const { code, out } = r.run();
    expect(out).toContain("NEW F2  sum.ts:2  warning\n    NEAR");
    expect(out).toContain("critical away from what changed since the last run (does not fail)  sum.ts:90\n    FAR");
    expect(code).toBe(1);
  });

  it("keep a failure open when the reviewer drops it without an answer from the author, or lists it for a person", () => {
    for (const status of ["dropped", "left"]) {
      const r = repository(first(finding()), later([verdict({ status })])).ready();
      r.run();
      r.write("sum.ts", "export const sum = 0;\n");
      const { code, out } = r.run();
      expect(out).toContain("FAIL 1 open");
      expect(code).toBe(1);
    }
  });

  it("fail on a problem in a changed file without changed lines: deleted, or only its mode", () => {
    const r = repository(first(), later([], [finding({ path: 'the "used".ts', message: "Still imported." }), finding({ path: "run.sh", message: "Not executable." })])).ready();
    r.write('the "used".ts', "export const used = 1;\n");
    r.write("run.sh", "true\n");
    r.run();
    rmSync(join(r.dir, 'the "used".ts'));
    chmodSync(join(r.dir, "run.sh"), 0o755);
    const { code, out } = r.run();
    expect(out).toContain("Still imported.");
    expect(out).toContain("FAIL 2 open");
    expect(code).toBe(1);
  });

  it("ask nothing and still fail when nothing changed", () => {
    const r = repository(first(finding())).ready();
    r.run();
    const { code, out } = r.run();
    expect(out).toContain("Nothing changed since the last run, so nobody was asked.");
    expect(code).toBe(1);
    expect(r.asked()).toBe(1);
  });

  it("read the whole change again after a merge of the base, without what came from there", () => {
    const r = repository(first(finding()), later([verdict()], [finding({ path: "caller.ts", line: 90, message: "It expects 1." })])).ready();
    r.git("commit", "-qam", "change");
    r.run();
    r.git("switch", "-q", "main");
    r.write("elsewhere.ts", "export const elsewhere = 1;\n");
    r.git("add", ".");
    r.git("commit", "-qm", "elsewhere");
    r.git("switch", "-q", "work");
    r.git("merge", "-q", "--no-edit", "main");
    r.write("sum.ts", "export const sum = 7;\n");
    expect(r.run().out).toContain("NEW F2  caller.ts:90  warning\n    It expects 1.");
    expect(r.prompt(2)).toContain("The base has moved since the last run, so the diff below is the whole change of the branch. Report what it breaks, also together with what is new in the base, but no problem that is in the base without this branch.");
    expect(r.prompt(2)).toContain("+export const sum = 7;");
    expect(r.prompt(2)).not.toContain("elsewhere");
  });

  it("judge the open failures again when the base now has the fix and the branch has no change left", () => {
    const r = repository(first(finding()), later([verdict()])).ready();
    r.git("commit", "-qam", "change");
    r.run();
    r.git("switch", "-q", "main");
    r.git("merge", "-q", "work");
    r.git("switch", "-q", "work");
    expect(r.run().out).toContain("PASS 0 open, 1 resolved");
  });

  it("read what another base makes part of the change", () => {
    const r = repository(first(), later()).ready();
    r.git("commit", "-qam", "change");
    r.write("second.ts", "export const second = 2;\n");
    r.git("add", ".");
    r.git("commit", "-qm", "second");
    r.run("--base", "HEAD~1");
    expect(r.prompt(1)).not.toContain("a + b, 1);");
    r.run();
    expect(r.prompt(2)).toContain("+  n.reduce((a, b) => a + b, 1);");
  });

  it("keep two branches apart", () => {
    const r = repository(first(finding())).ready();
    r.run();
    r.git("switch", "-qc", "second");
    expect(r.run().code).toBe(2);
    r.git("switch", "-q", "work");
    expect(r.run().out).toContain("FAIL 1 open");
  });
});

describe("an answer", () => {
  it("that stands ends the failure, and a real problem is listed for a person without ids", () => {
    const r = repository(
      first(finding(), finding({ line: 1, message: "Not true." })),
      later([
        verdict({ status: "left", why: "The sum is one too high, see F2.", author_reason: "The page expects it." }),
        verdict({ id: "F2", status: "dropped", why: "It cannot happen." }),
      ]),
    ).ready();
    r.run();
    expect(r.run("answer", "F1", "The page takes 1 away again.").code).toBe(0);
    r.run("answer", "F2", "The type rules it out.");
    const { code, out } = r.run();
    expect(r.prompt(2)).toContain("the author's answer: The page takes 1 away again.");
    expect(r.prompt(2)).toContain(`\`git diff ${r.git("rev-parse", "main")}\` shows the whole change. A file that git does not track yet is not in it: all of that file is new on this branch.`);
    expect(out).toContain("- sum.ts:2: The sum is one too high, see the finding at sum.ts:1.\n  Author: The page expects it.\n  First reported as: The sum starts at 1.");
    expect(out).toContain("F2  sum.ts:1  dropped: It cannot happen.");
    expect(out).toContain("PASS 0 open, 0 resolved, 1 dropped, 1 left for a person (run 2)");
    expect(code).toBe(0);
  });

  it("comes back once with a ground, and the second one ends the failure whatever the reviewer says", () => {
    const thin = verdict({ status: "open", ground: "reason_too_thin", why: "The branch adds this.", author_reason: "Out of scope." });
    const r = repository(first(finding()), later([thin]), later([thin])).ready();
    r.run();
    r.run("answer", "F1", "Out of scope.");
    const back = r.run();
    expect(back.out).toContain("still open: Your answer does not say what speaks against the fix. The branch adds this.");
    expect(back.code).toBe(1);
    r.run("answer", "F1", "Still out of scope.");
    const end = r.run();
    expect(r.prompt(3)).toContain("the author's second answer, this failure ends now: Still out of scope.");
    expect(end.out).toContain("PASS 0 open, 0 resolved, 0 dropped, 1 left for a person (run 3)");
    expect(end.code).toBe(0);
  });

  it("ends the failure when the reviewer keeps it open without a ground, or without what belongs to the ground", () => {
    for (const ground of ["none", "reason_false", "other_fix"]) {
      const r = repository(first(finding()), later([verdict({ status: "open", ground })])).ready();
      r.run();
      r.run("answer", "F1", "It costs a query for each row.");
      const { code, out } = r.run();
      expect(out).toContain("Author: It costs a query for each row.");
      expect(code).toBe(0);
    }
  });

  it("that rejects only the fix gets another fix", () => {
    const r = repository(first(finding()), later([verdict({ status: "open", ground: "other_fix", new_fix: "Take 1 away at the end." })])).ready();
    r.run();
    r.run("answer", "F1", "Starting at 0 breaks the page.");
    const { code, out } = r.run();
    expect(out).toContain("fix: Take 1 away at the end.");
    expect(out).not.toContain("sum([]) is 0.");
    expect(code).toBe(1);
  });

  it("is not lost when several are given at the same moment", () => {
    const ids = ["F1", "F2", "F3", "F4"];
    const r = repository(first(...ids.map(() => finding())), later(ids.map((id) => verdict({ id, status: "dropped" })))).ready();
    r.run();
    const answers = ids.map((id) => `'${process.execPath}' '${COMMAND}' answer ${id} 'The reason for ${id}.' &`);
    expect(spawnSync("sh", ["-c", `${answers.join(" ")} wait`], { cwd: r.dir, env: r.env }).status).toBe(0);
    expect(r.run().out).toContain("PASS 0 open, 0 resolved, 4 dropped");
    for (const id of ids) expect(r.prompt(2)).toContain(`the author's answer: The reason for ${id}.`);
  });

  it("needs an open failure and a reason", () => {
    const r = repository(first(finding())).ready();
    expect(r.run("answer", "F1", "Too early.").code).toBe(2);
    r.run();
    expect(r.run("answer", "F9", "No such failure.").code).toBe(2);
    expect(r.run("answer", "F1", " ").code).toBe(2);
    expect(r.log().filter((e) => e.type === "answer")).toEqual([]);
  });
});

describe("the log", () => {
  it("holds everything in order and is read by every later run", () => {
    const r = repository(
      first(finding()),
      later([verdict({ status: "open", ground: "reason_false", refuted: "sum.ts:2 shows it.", why: "It starts at 1." })]),
      later([verdict()], [finding({ line: 1, message: "The type is gone." })]),
      later([verdict({ id: "F2" })]),
    ).ready();
    r.run();
    r.run("answer", "F1", "It starts at 0.");
    r.run();
    r.write("sum.ts", "export const sum = 0;\n");
    r.run();
    r.write("sum.ts", "export const sum: number = 0;\n");
    expect(r.run().code).toBe(0);
    expect(r.log().map((e) => [e.type, e.run, e.id, e.status].filter((x) => x !== undefined).join(" "))).toEqual([
      "scope 0", "run 1", "finding 1 F1", "answer 1 F1", "run 2", "verdict 2 F1 open",
      "run 3", "verdict 3 F1 resolved", "finding 3 F2", "run 4", "verdict 4 F2 resolved",
    ]);
    const shown = r.prompt(4);
    expect(shown).toContain("after run 1 the author refused: It starts at 0.");
    expect(shown).toContain("run 2: kept open: Your answer rests on a false statement. It starts at 1. sum.ts:2 shows it.");
    expect(shown).toContain("run 3: resolved: sum.ts:2 starts at 0.");
  });
});

describe("could not run", () => {
  const says = "This is not a pass.";

  it("is exit 2 when codex fails, and says why", () => {
    const r = repository().ready();
    r.fail(1, '{"type":"turn.failed","error":{"message":"usage limit reached"}}\n');
    const { code, out } = r.run();
    expect(out).toContain("codex ended with 1: usage limit reached");
    expect(out).toContain(says);
    expect(code).toBe(2);
    expect(r.state()).toBeUndefined();
  });

  it("is exit 2 when the answer is missing, not JSON, or not in the agreed form", () => {
    for (const answers of [[], ["not json"], [{}], [{ findings: "none" }], [{ findings: [{ ...finding(), line: "2" }] }], [{ findings: [{ ...finding(), severity: "bad" }] }]]) {
      const { code, out } = repository(...answers).ready().run();
      expect(out).toContain(says);
      expect(code).toBe(2);
    }
  });

  it("is exit 2 when the reviewer cannot open files", () => {
    const r = repository(first()).ready();
    writeFileSync(join(r.fake, "no-sandbox"), "");
    const { code, out } = r.run();
    expect(out).toContain("its sandbox does not start on this machine (bwrap: not permitted)");
    expect(code).toBe(2);
    expect(r.asked()).toBe(0);
  });

  it("is exit 2 when codex has no login, or one that bills an API account", () => {
    for (const [file, text, says] of [["no-login", "", "codex is not logged in"], ["codex-login", "API key configured - sk-secret", "would be billed to an API account"]] as const) {
      const r = repository(first()).ready();
      writeFileSync(join(r.fake, file), text);
      const { code, out } = r.run();
      expect(out).toContain(says);
      expect(out).not.toContain("sk-secret");
      expect(code).toBe(2);
      expect(r.asked()).toBe(0);
    }
  });

  it("is exit 2 when the files or the answers change while it runs", () => {
    const r = repository(first(finding()), later([verdict()]), later([verdict()])).ready();
    r.run();
    r.write("sum.ts", "export const sum = 0;\n");
    r.during(2, `echo '// more' >> '${r.dir}/sum.ts'`);
    expect(r.run().out).toContain("files changed while the check was running");
    r.during(3, `cd '${r.dir}' && '${process.execPath}' '${COMMAND}' answer F1 'Meanwhile.'`);
    const { code, out } = r.run();
    expect(out).toContain("another oktopush wrote to this branch's log");
    expect(code).toBe(2);
    expect(r.state()).toMatchObject({ runs: 1, failures: [{ status: "open" }] });
    expect(r.log().at(-1)).toMatchObject({ type: "answer", run: 1, reason: "Meanwhile." });
  });

  it("is exit 2 when the log cannot be written, and the ids are kept", () => {
    const r = repository(first(finding()), later([verdict()], [finding({ line: 1, message: "The type is gone." })])).ready();
    const log = join(r.dir, ".git", "oktopush", "work", "log.jsonl");
    r.during(1, `mv '${log}' '${log}.away' && mkdir '${log}'`);
    expect(r.run().code).toBe(2);
    expect(r.run("answer", "F1", "The page takes 1 away again.").code).toBe(2);
    rmSync(log, { recursive: true });
    renameSync(`${log}.away`, log);
    r.write("sum.ts", "export const sum = 0;\n");
    expect(r.run().out).toContain("NEW F2  sum.ts:1  warning");
  });

  it("is exit 2 with the place when a line of the log is only half written", () => {
    const r = repository(first(finding()), later([verdict()])).ready();
    r.run();
    const log = join(r.dir, ".git", "oktopush", "work", "log.jsonl");
    const whole = readFileSync(log, "utf8");
    writeFileSync(log, `${whole}{"at":"2026`);
    r.write("sum.ts", "export const sum = 0;\n");
    const { code, out } = r.run();
    expect(out).toContain("line 4 of ");
    expect(out).toContain("log.jsonl cannot be read. Remove that line and run again");
    expect(code).toBe(2);
    writeFileSync(log, whole);
    expect(r.run().code).toBe(0);
  });

  it("is exit 2 when the change is too large to send", () => {
    const r = repository(first()).ready();
    r.write("large.txt", "x".repeat(MAX_DIFF));
    const { code, out } = r.run();
    expect(out).toContain("the change is too large");
    expect(code).toBe(2);
    expect(r.asked()).toBe(0);
  });

  it("changes nothing in a later run without one verdict for each failure: the failure and its answer are still there", () => {
    const r = repository(first(finding()), later(), later([verdict(), verdict({ status: "open" })])).ready();
    r.run();
    r.run("answer", "F1", "The page takes 1 away again.");
    const before = r.state();
    expect(r.run().out).toContain("codex gave no verdict on F1");
    const { code, out } = r.run();
    expect(out).toContain("codex gave two verdicts on F1");
    expect(code).toBe(2);
    expect(r.state()).toEqual(before);
    expect(r.log().at(-1).type).toBe("answer");
  });

  it("is exit 2 without codex, without a change, without a base and with a wrong command", () => {
    const missing = repository().ready();
    rmSync(join(missing.fake, "codex"));
    missing.write("bin.txt", "");
    const path = spawnSync(process.execPath, [COMMAND, "--base", "main"], {
      cwd: missing.dir, encoding: "utf8", env: { ...missing.env, PATH: gitOnly(missing.fake) },
    });
    expect(path.stdout).toContain("oktopush could not run: codex:");
    expect(path.status).toBe(2);

    const clean = repository(first()).ready();
    clean.git("checkout", "-q", "sum.ts");
    expect(clean.run().out).toContain("nothing is changed against main");
    const undone = repository(first()).ready();
    expect(undone.run().code).toBe(0);
    undone.git("checkout", "-q", "sum.ts");
    expect(undone.run().code).toBe(2);
    expect(clean.run().code).toBe(2);
    expect(clean.run("--base", "nowhere").code).toBe(2);
    expect(clean.run("chekc").code).toBe(2);
    expect(clean.run("--bsae", "main").code).toBe(2);
    expect(clean.asked()).toBe(0);
  });
});

/** A PATH with git and nothing else, so that a codex or claude on this machine is not found. */
function gitOnly(dir: string): string {
  const path = join(dir, "git-only");
  mkdirSync(path);
  writeFileSync(join(path, "git"), `#!/bin/sh\nPATH='${process.env.PATH}' exec git "$@"\n`);
  chmodSync(join(path, "git"), 0o755);
  return path;
}

describe("Claude as the reviewer", () => {
  const claude = ["--harness", "claude"];

  it("may only read, inside the repository, and gets the login but no API key and nothing of a Claude session around it", () => {
    const r = repository(first(finding())).ready();
    Object.assign(r.env, { ANTHROPIC_API_KEY: "key", ANTHROPIC_BASE_URL: "x", CLAUDECODE: "1", CLAUDE_CODE_PLUGIN_DIRS: "x", CLAUDE_CODE_OAUTH_TOKEN: "login", CLAUDE_CONFIG_DIR: "kept" });
    const { code, out } = r.run(...claude);
    expect(out).toContain("F1  sum.ts:2  warning");
    expect(out).toContain("Harness claude: claude-that-answered, effort medium\nFAIL 1 open");
    expect(code).toBe(1);
    expect(r.args(1)).toContain("--tools Read,Grep,Glob --restricted --permission-mode dontAsk --setting-sources  --strict-mcp-config --no-session-persistence");
    const names = readFileSync(join(r.fake, "env-1"), "utf8").split("\n").filter((l) => /^(CLAUDE|ANTHROPIC)/.test(l)).sort();
    expect(names).toEqual(["CLAUDE_CODE_OAUTH_TOKEN=login", "CLAUDE_CONFIG_DIR=kept"]);
    expect(r.prompt(1)).toContain("+  n.reduce((a, b) => a + b, 1);");
  });

  it("asks the same model in every run, by default Sonnet", () => {
    const r = repository(first(finding()), later([verdict()])).ready();
    r.run(...claude);
    r.write("sum.ts", "export const sum = 0;\n");
    r.run(...claude);
    for (const n of [1, 2]) expect(r.args(n)).toContain("--model claude-sonnet-5-6 --effort medium");
  });

  it("judges what codex found, and the other way round, on the same state and log", () => {
    const r = repository(first(finding()), later([verdict({ status: "left", why: "It stays.", author_reason: "The page." })], [finding({ line: 1, message: "The type is gone." })]), later([verdict({ id: "F2" })])).ready();
    r.write("other.ts", "export const other = 1;\n");
    r.run();
    r.run("answer", "F1", "The page takes 1 away again.");
    r.write("sum.ts", "export const sum = 1;\n");
    expect(r.run(...claude).out).toContain("F1  sum.ts:2  left for a person");
    const asked = r.prompt(2);
    expect(asked).toContain("the author's answer: The page takes 1 away again.");
    // It has no shell to look at the whole change itself.
    expect(asked).not.toContain("git diff");
    expect(asked.split("THE WHOLE CHANGE OF THE BRANCH")[1]).toContain("+export const other = 1;");
    expect(asked.split("DIFF SINCE THE LAST RUN")[1]).not.toContain("+export const other = 1;");
    r.write("sum.ts", "export const sum: number = 1;\n");
    expect(r.run().out).toContain("PASS 0 open, 1 resolved, 0 dropped, 1 left for a person (run 3)");
    expect(r.prompt(3)).toContain("run 2: left for a person: It stays.");
    expect(r.log().filter((e) => e.type === "run").map((e) => [e.harness, e.model, e.effort, e.tokens])).toEqual([
      ["codex", "gpt-6.2-sol", "low", { input: 40, cache_write: 0, cache_read: 60, output: 7 }],
      ["claude", "claude-that-answered", "medium", { input: 5, cache_write: 40, cache_read: 60, output: 9 }],
      ["codex", "gpt-6.2-sol", "low", { input: 40, cache_write: 0, cache_read: 60, output: 7 }],
    ]);
  });

  it("that cannot run is exit 2, names the other harness and does not switch to it", () => {
    const inside = '{"tool_name":"Read","tool_input":{"file_path":"sum.ts"}}';
    const cases: [string, string, string][] = [
      ["login", '{"loggedIn":false}', "claude is not logged in. Run: claude auth login"],
      ["login", '{"loggedIn":true,"authMethod":"api_key"}', "would be billed to an API account"],
      ["reply-1", '{"is_error":true,"result":"You\'ve hit your limit"}', "claude ended with 0: You've hit your limit"],
      ["reply-1", "", "claude ended with 0"],
      ["reply-1", '{"is_error":false,"result":"I could not decide."}', "claude gave no readable answer: I could not decide."],
      ["denied-1", inside, "claude could not open files of this repository: sum.ts"],
      ["denied-1", '{"tool_name":"Grep","tool_input":{"pattern":"sum"}}', "claude could not open files of this repository"],
    ];
    for (const [file, text, says] of cases) {
      const r = repository(first()).ready();
      writeFileSync(join(r.fake, file), text);
      const { code, out } = r.run(...claude);
      expect(out).toContain(says);
      expect(out).toContain("The other harness is a choice: oktopush --harness codex\nNothing was checked. This is not a pass.");
      expect(code).toBe(2);
      expect(r.state()).toBeUndefined();
      expect(existsSync(join(r.fake, "keys-1"))).toBe(false);
    }
  });

  it("may not be refused a search of the repository by its full path", () => {
    const r = repository(first()).ready();
    writeFileSync(join(r.fake, "denied-1"), JSON.stringify({ tool_input: { pattern: `${r.dir}/**/*.ts` } }));
    expect(r.run(...claude).code).toBe(2);
  });

  it("may not be refused a folder of the repository that is closed to this user, but may guess a wrong name", () => {
    for (const [name, code] of [["closed/a.ts", 2], ["guess/a.ts", 0], ["sum.ts/a", 0]] as const) {
      const r = repository(first()).ready();
      r.write(".gitignore", "closed\n");
      mkdirSync(join(r.dir, "closed"));
      r.write("closed/a.ts", "");
      chmodSync(join(r.dir, "closed"), 0o000);
      writeFileSync(join(r.fake, "denied-1"), JSON.stringify({ tool_input: { file_path: name } }));
      expect(r.run(...claude).code).toBe(code);
      chmodSync(join(r.dir, "closed"), 0o755);
    }
  });

  it("gets neither a too large change nor a too large difference to the last run", () => {
    const r = repository(first()).ready();
    r.run();
    r.write("large.txt", "x".repeat(MAX_DIFF));
    expect(r.run(...claude).out).toContain("the change is too large");
    const small = repository(first()).ready();
    small.write("large.txt", "x\n".repeat(MAX_DIFF / 4));
    small.run();
    small.write("large.txt", "y\n".repeat(MAX_DIFF / 4));
    expect(small.run(...claude).out).toContain("the change is too large");
    expect(small.asked()).toBe(1);
  });

  it("may be refused what lies outside the repository, also behind a link", () => {
    const r = repository(first()).ready();
    symlinkSync(r.fake, join(r.dir, "link"));
    writeFileSync(join(r.fake, "denied-1"), [{ file_path: "/etc/hosts" }, { path: "link" }, { pattern: "/somewhere/*.ts" }].map((tool_input) => JSON.stringify({ tool_input })).join(","));
    expect(r.run(...claude).code).toBe(0);
  });
});

describe("the choice of harness, model and effort", () => {
  const config = (r: ReturnType<typeof repository>) => join(r.env.XDG_CONFIG_HOME!, "oktopush", "config.json");
  /** What `use` prints, without the last line. */
  const shown = (out: string) => out.split("\n").slice(0, 3).map((l) => l.replace(/ +/g, " "));

  it("takes the option before the environment, that before what was saved, and that before the default", () => {
    const r = undecided();
    expect(shown(r.run("use").out)).toEqual(["harness claude (default)", "model claude-sonnet-5-6 (default)", "effort medium (default)"]);
    expect(shown(r.run("use", "claude", "--model", "saved-model", "--effort", "low").out)).toEqual(["harness claude (saved)", "model saved-model (saved)", "effort low (saved)"]);
    r.env.OKTOPUSH_EFFORT = "max";
    expect(shown(r.run("use").out)).toEqual(["harness claude (saved)", "model saved-model (saved)", "effort max (OKTOPUSH_EFFORT)"]);
    r.env.OKTOPUSH_HARNESS = "codex";
    expect(shown(r.run("use").out)).toEqual(["harness codex (OKTOPUSH_HARNESS)", "model gpt-6.2-sol (default)", "effort max (OKTOPUSH_EFFORT)"]);
  });

  it("is by default Claude, and codex only when Claude is not installed", () => {
    const r = undecided();
    r.env.PATH = gitOnly(r.fake);
    expect(shown(r.run("use").out)[0]).toBe("harness claude (default)");
    symlinkSync(join(r.fake, "codex"), join(r.env.PATH, "codex"));
    expect(shown(r.run("use").out)).toEqual(["harness codex (default, claude is not installed)", "model gpt-6.2-sol (default)", "effort low (default)"]);
    symlinkSync(join(r.fake, "claude"), join(r.env.PATH, "claude"));
    expect(shown(r.run("use").out)[0]).toBe("harness claude (default)");
  });

  it("is what the check runs with, in every run", () => {
    const r = undecided(first(finding()), later([verdict()], [finding()]), later([verdict({ id: "F2" })])).ready();
    r.run("use", "claude", "--model", "saved-model", "--effort", "low");
    expect(r.run().out).toContain("Harness claude: ");
    r.env.OKTOPUSH_MODEL = "env-model";
    r.write("sum.ts", "export const sum = 0;\n");
    r.run();
    r.write("sum.ts", "export const sum = 7;\n");
    r.run("--effort", "max", "--model", "option-model");
    expect(r.args(1)).toContain("--model saved-model --effort low");
    expect(r.args(2)).toContain("--model env-model --effort low");
    expect(r.args(3)).toContain("--model option-model --effort max");
  });

  it("never hands a model of one harness to the other when somebody switches", () => {
    const r = undecided(first(), later(), later()).ready();
    r.run("use", "claude", "--model", "claude-model", "--effort", "max");
    r.run("--harness", "codex");
    expect(r.args(1)).toContain('-m gpt-6.2-sol -c model_reasoning_effort="low"');
    Object.assign(r.env, { OKTOPUSH_HARNESS: "claude", OKTOPUSH_MODEL: "claude-model" });
    r.write("sum.ts", "export const sum = 0;\n");
    r.run("--harness", "codex");
    expect(r.args(2)).toContain("-m gpt-6.2-sol");
    Object.assign(r.env, { OKTOPUSH_HARNESS: undefined, OKTOPUSH_MODEL: undefined });
    r.run("use", "codex", "--effort", "high");
    // Saved for each harness: going back finds the model again.
    expect(shown(r.run("use", "claude").out)).toEqual(["harness claude (saved)", "model claude-model (saved)", "effort max (saved)"]);
    r.write("sum.ts", "export const sum = 7;\n");
    r.run("--harness", "codex");
    expect(r.args(3)).toContain('-m gpt-6.2-sol -c model_reasoning_effort="high"');
  });

  it("is forgotten with --reset, and needs no repository", () => {
    const r = undecided();
    const { env } = r;
    const use = (...args: string[]) => spawnSync(process.execPath, [COMMAND, "use", ...args], { cwd: r.fake, env, encoding: "utf8" });
    expect(use("claude").status).toBe(0);
    expect(existsSync(config(r))).toBe(true);
    expect(shown(use("--reset").stdout)[0]).toBe("harness claude (default)");
    expect(existsSync(config(r))).toBe(false);
  });

  it("lies under ~/.config without XDG_CONFIG_HOME, and never in the repository", () => {
    const r = undecided();
    r.env.XDG_CONFIG_HOME = undefined;
    r.run("use", "claude");
    expect(readFileSync(join(r.env.HOME!, ".config", "oktopush", "config.json"), "utf8")).toContain('"harness": "claude"');
    expect(r.git("status", "--porcelain")).toBe("M sum.ts");
  });

  it("that cannot be read is exit 2 with the path, also when an option would win, and --reset removes it", () => {
    for (const content of ["{", "[]", '{"harness":"gemini"}', '{"harness":7}', '{"gemini":{}}', '{"claude":"opus"}', '{"claude":{"modle":"x"}}', '{"claude":{"model":""}}']) {
      const r = undecided(first()).ready();
      r.run("use", "codex");
      writeFileSync(config(r), content);
      for (const args of [[], ["--harness", "codex"], ["use"], ["use", "codex"]]) {
        const { code, out } = r.run(...args);
        expect(out).toContain(config(r));
        expect(code).toBe(2);
      }
      expect(r.asked()).toBe(0);
      expect(r.run("use", "--reset").code).toBe(0);
      expect(r.run().code).toBe(0);
    }
    const folder = undecided(first()).ready();
    mkdirSync(config(folder), { recursive: true });
    expect(folder.run().out).toContain(`the saved choice in ${config(folder)} cannot be read`);
  });

  it("is exit 2 for a harness that does not exist, and for a command that says two things", () => {
    const r = undecided(first()).ready();
    expect(r.run("--harness", "toString").out).toContain('--harness: there is no harness "toString", only codex and claude');
    for (const args of [["use", "gemini"], ["use", "claude", "codex"], ["use", "--model", "x"], ["use", "--harness", "claude"], ["use", "claude", "--reset"], ["use", "--reset", "--effort", "low"], ["--reset"], ["--model", ""]]) {
      expect(r.run(...args).code).toBe(2);
    }
    r.env.OKTOPUSH_HARNESS = "gemini";
    expect(r.run().out).toContain('OKTOPUSH_HARNESS: there is no harness "gemini"');
    expect(existsSync(config(r))).toBe(false);
    expect(r.asked()).toBe(0);
  });
});

describe("--json", () => {
  it("gives the verdict, the findings and who answered, with the same exit codes", () => {
    const r = repository(first(finding(), finding({ severity: "suggestion", message: "A name." })), later([verdict()])).ready();
    const fails = r.run("--json");
    const { findings, ...rest } = JSON.parse(fails.out);
    expect(fails.code).toBe(1);
    expect(rest).toEqual({
      verdict: "FAIL", run: 1, harness: "codex", model: "gpt-6.2-sol", effort: "low", tokens: { input: 40, cache_write: 0, cache_read: 60, output: 7 },
      suggestions: [{ severity: "suggestion", path: "sum.ts", line: 2, message: "A name." }],
    });
    expect(findings).toEqual([{ id: "F1", status: "open", run: 1, ...finding() }]);
    expect(JSON.parse(r.run("--json").out)).toMatchObject({ verdict: "FAIL", run: 1, harness: null, tokens: null });
    r.write("sum.ts", "export const sum = 0;\n");
    const passes = r.run("--json");
    expect(JSON.parse(passes.out)).toMatchObject({ verdict: "PASS", findings: [{ id: "F1", status: "resolved", why: "sum.ts:2 starts at 0." }] });
    expect(passes.code).toBe(0);
  });

  it("says when it could not run", () => {
    const { code, out } = repository().run("--json");
    expect(JSON.parse(out)).toMatchObject({ verdict: "COULD_NOT_RUN", why: expect.stringContaining("needs a scope note") });
    expect(code).toBe(2);
  });
});

describe("the package", () => {
  it("takes neither settings nor code from the repository it runs in", () => {
    const r = undecided(first()).ready();
    r.write(".env", "OKTOPUSH_HARNESS=codex\nOKTOPUSH_MODEL=from-the-branch\nCLAUDE_CONFIG_DIR=/from/the/branch\n");
    r.write("bunfig.toml", 'preload = ["./preload.ts"]\n');
    r.write("preload.ts", 'console.log("code of the branch");\n');
    const { status, stdout } = spawnSync(COMMAND, ["--base", "main"], { cwd: r.dir, env: { ...r.env, PATH: `${r.env.PATH}:${dirname(process.execPath)}` }, encoding: "utf8" });
    expect(stdout).toContain("Harness claude: claude-that-answered, effort medium");
    expect(r.args(1)).toContain("--model claude-sonnet-5-6");
    expect(stdout).not.toContain("code of the branch");
    expect(status).toBe(0);
  });

  it("runs from what `pack` puts into it, under the name in package.json", () => {
    const r = repository(first()).ready();
    const to = join(r.dir, "..", "package");
    mkdirSync(to);
    expect(spawnSync(process.execPath, ["pm", "pack", "--destination", to], { cwd: join(import.meta.dir, ".."), encoding: "utf8" }).status).toBe(0);
    expect(spawnSync("tar", ["xzf", readdirSync(to)[0]!], { cwd: to }).status).toBe(0);
    const bin = join(to, "package", packageJson.bin.oktopush);
    const { status, stdout } = spawnSync(bin, ["--base", "main"], { cwd: r.dir, env: { ...r.env, PATH: `${r.env.PATH}:${dirname(process.execPath)}` }, encoding: "utf8" });
    expect(stdout).toContain("PASS 0 open");
    expect(status).toBe(0);
  });
});

describe("changedLines", () => {
  it("counts the lines of the new file, and does not read a changed line as a header", () => {
    const diff = [
      "--- a/a b.sql", "+++ b/a b.sql\t", "@@ -1,3 +1,3 @@", " one", "--- old comment", "+++ b/not-a-file", " two",
      "@@ -9 +9,0 @@", "-gone", "--- a/deleted.ts", "+++ /dev/null", "@@ -1 +0,0 @@", "-x",
    ].join("\n");
    expect([...changedLines(diff)]).toEqual([["a b.sql", new Set([2, 9])]]);
  });
});
