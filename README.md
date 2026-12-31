# oktopush

A review of your branch on your own machine, before you push. It asks a model
for the problems a pull request review would raise, and says PASS or FAIL
like a test suite. You fix or answer what it finds and run it again.

It is made by The AI Team, who also make [OKtoMerge](https://oktomerge.dev).
oktopush checks before the push, on your machine. OKtoMerge reviews every push
to the pull request and reports one check that says when it is ready to merge.
See [Before and after the push](#before-and-after-the-push).

**You choose who reviews.** Claude with Sonnet 5.6 is the default, or codex with
Sol if only codex is installed. This saves another choice for you on this machine:

```bash
oktopush use codex                     # or: oktopush use claude
oktopush use claude --model claude-opus-5-6 --effort high
oktopush use                           # shows what is in effect, and why
```

## Install

```bash
bun install -g @theaiteam/oktopush
```

You need:

- **[bun](https://bun.sh) 1.4 or later.** The command runs on bun, so `node` and
  `npx` alone are not enough. The command is then in `~/.bun/bin`, which has to
  be in your PATH.
- **git**
- **One of the two harnesses:** `codex`, logged in with a ChatGPT account, or
  `claude`, logged in with a Claude subscription.

It has no other dependencies. To change it, install it
[from a checkout](#from-a-checkout).

## Use

In the branch you want to check:

```bash
oktopush scope "Adds a size limit to uploads." "Leaves the storage format alone."
oktopush                                  # check. PASS exit 0, FAIL exit 1
oktopush answer F2 "The limit is set by the proxy in front, see deploy/proxy.yaml."
oktopush                                  # only the open failures and what changed since
```

- **Scope note.** Two sentences, written before the first check, so before any
  finding is known: what the branch newly does, and what it leaves alone. The
  first check does not show it to the model. Later ones use it to judge an
  answer such as "out of scope".
- **The check** reads the change against the base, uncommitted and new files
  included. Files that git ignores are left out. A critical finding or a
  warning is a failure, a suggestion is only printed.
- **Answers.** If a failure is wrong, or the fix costs more than the problem,
  say why. The next check judges the answer. A real problem with a good reason
  against the fix is listed for a person and no longer fails. An answer can be
  sent back once: when it rests on a false statement, when it says nothing
  against the fix, or when there is a better fix. A second answer always ends
  the failure.
- **After a rebase or a merge of the base** the next check reads the whole
  change again. The log still holds.
- **Exit 2** means that the check could not run: no login, a usage limit, no
  readable answer, files that changed or could not be opened while it ran, or
  no change to check and no open failure to judge. It is never a pass.

| Option | Default | |
|---|---|---|
| `--harness` | `claude`, or `codex` if only codex is installed | `codex` or `claude` |
| `--model`, `--effort` | see below | Anything the harness knows. |
| `--base` | `origin/main` | What the branch is compared with. Fetch first. |
| `--json` | | For a program: verdict, findings, harness, model and tokens. The exit codes are the same. `COULD_NOT_RUN` is the verdict of exit 2. |

## Before and after the push

| | oktopush | [OKtoMerge](https://oktomerge.dev) |
|---|---|---|
| When | before you push | on every push to a pull request |
| Where | a command on your machine | a GitHub App |
| Runs on | your own codex or Claude subscription | credits for your GitHub org |
| Result | PASS or FAIL in the terminal | findings as comments on the diff, and one check that can block the merge |
| Who sees it | you and your coding agent | everybody on the pull request |

Each works without the other. oktopush does not replace the review on the pull
request: it runs only when somebody starts it, and nothing on GitHub knows that
it passed. It sends nothing to OKtoMerge. What it leaves for a person belongs
in the text of the pull request.

OKtoMerge is in early access. You can sign up at
[oktomerge.dev](https://oktomerge.dev).

## Harness, model and effort

| Harness | Default model | Effort |
|---|---|---|
| `codex` | `gpt-6.2-sol` | low |
| `claude` | `claude-sonnet-5-6` | medium |

The model does both jobs: it reads the change, and later it judges your answers.

For each of the three, the first that is set counts:

1. the option: `--harness`, `--model`, `--effort`
2. the environment: `OKTOPUSH_HARNESS`, `OKTOPUSH_MODEL`, `OKTOPUSH_EFFORT`
3. what `oktopush use` saved, in `$XDG_CONFIG_HOME/oktopush/config.json` or
   `~/.config/oktopush/config.json`
4. the default

- **Name the harness together with a model.** `--model` or `OKTOPUSH_MODEL` alone
  goes to the harness that is in effect. Up to version 0.1.0 the default was
  codex, so a Sol model set alone now needs `--harness codex` next to it.
- **Model and effort are saved for each harness.** When you switch, a Claude
  model does not end up with codex. In the environment, a model next to
  `OKTOPUSH_HARNESS` counts only for that harness.
- **`oktopush use --reset`** removes the saved choice. A saved file that cannot
  be read, or that names an unknown harness, is exit 2 with its path.
- **A repository cannot choose,** also not with a `.env`. Otherwise a branch
  could pick its own reviewer. Its `AGENTS.md` and `CLAUDE.md` are read as files
  under review and not as instructions.
- **One branch, one log.** What one harness found the other can judge in a
  later run. If the chosen one cannot run, for example because it is not logged
  in, oktopush says so and stops. It never switches by itself.
- **From an agent in Claude Code** it works too. The reviewer gets nothing of
  the session around it. The agent's shell stops a command after two minutes
  unless it is told otherwise, and a check with Claude can take longer: give
  the command ten minutes, or run it in the background.
- **Where the change goes.** To OpenAI through `codex`, or to Anthropic through
  `claude`. Both also read other files to check what they find, and neither can
  write. `codex` runs in its own read-only sandbox. `claude` gets the three
  tools that read and search files, only inside the repository, and no shell.
- **Your login, not an API account.** The API keys of both are taken out of
  their environment, and a login with an API key is refused.

### "Its sandbox does not start on this machine"

This is about `codex` only, `claude` needs no sandbox. Without it codex cannot
open a file and would judge the diff alone, so oktopush stops with exit 2.
Ubuntu 24.04 is such a machine: it does not let a program without an AppArmor
profile create the sandbox. Three ways:

- `--harness claude`
- run it in a container
- an AppArmor profile for the `bwrap` that comes with codex, see
  [openai/codex#29908](https://github.com/openai/codex/issues/29908). It needs
  root, it has to name the `bwrap` of the codex that is first in the PATH, and
  that codex has to know the model (0.159.1 does not know Sol, 0.177.4 does).
  With it every program of yours can use that `bwrap` to get around the
  restriction.

On macOS codex works directly: tried on macOS 26 with codex 0.178.0 and bun
1.4.2.

## What it keeps

`<git folder>/oktopush/<branch>/`, never among the tracked files: `state.json`
for the next run, `log.jsonl` with every finding, answer and verdict, and a
git index and objects with the content of the changed files at each run, also
of files you have deleted since. The model reads the log each time, so a
settled question is not raised again. Each run's harness, model and tokens
are in it. Delete the folder to start over, for example to have the other
harness read the same change. Nothing else deletes it.

## Known limits

- **A new problem far from your last change does not fail.** After the first
  check, a critical finding or a warning counts only within ten lines of what
  changed since. In a file without changed lines to go by, such as a deleted or
  binary one, it counts anywhere, and after a rebase or a merge of the base
  everything counts. Anything else is printed with "does not fail", also a caller
  in another file that your fix broke. Read these lines.
- **Some changes are not seen:** files marked `assume-unchanged` or
  `skip-worktree` in git, and uncommitted changes inside a submodule. Of a file
  that `.gitattributes` marks as `-diff`, the model gets only the name.
- **One check at a time for a branch.** There is no lock. Two that end at the
  same moment can overwrite each other's state.
- **Filters in your git config run,** as they do on `git add`.
- **A crash between the two files it writes** can leave a run out of the log.

## What to expect

Measured on December 30 and 31, 2026, on seven pull requests as they were
before their first review. They hold twelve known problems. The authors fixed
all of them, and a second model confirmed eleven as right and worth fixing
without knowing that. This is what one check of all seven finds:

| | Of the 12 | Reported so that it fails | All failures raised | Time for one | List price for one |
|---|---:|---:|---:|---:|---:|
| Sol, low (three times) | 7, 6, 7 | 7, 5, 6 | 52, 52, 58 | 21 to 64 s | about $0.10 |
| Sonnet 5.6, medium (twice) | 7, 9 | 7, 8 | 29, 29 | 36 to 109 s | $0.38 |
| Sonnet 5.6, high (once) | 8 | 7 | 32 | 49 to 157 s | $0.51 |
| Opus 5.6, medium (once) | 9 | 7 | 39 | 46 to 148 s | $1.01 |

- **Twelve is a small number,** and a problem that nobody has seen is not in
  it. So a PASS does not mean that the branch is right.
- **Sonnet raises about half of what Sol raises.** On the seven and five more pull
  requests that is 39 failures against 83. Most of both are true. How many are worth
  a warning depends on who checks. Of the new ones, a Claude model picks 26 of
  Sonnet's 32 and 21 of Sol's 76. Sol picks 30 and 63. This is why Claude is the
  default: a coding agent works on every failure, also on one that is not worth it.
- **Sonnet is softer as the judge of answers.** Of 22 saved answers of a coding
  agent, Sol sent seven back in both of its rounds, rightly. Sonnet 5.6 sent
  back four of them in one round and five in the other.
- **Two checks of the same code differ** by a few findings. Two of the twelve
  problems are missing tests: Sol named neither of them in its three runs, Sonnet
  5.6 only one.
- **With a coding agent** that worked until PASS, with Sol as the reviewer,
  five pull requests took 2 to 6 checks and 4 to 15 minutes. The agent
  sometimes built more than the branch needed. Read what it added. With Claude
  as the reviewer no such loop was run.

All of this comes from a small set of repositories, mostly TypeScript, with
changes of up to about 3,000 lines. [How it was measured](docs/results.md) has
every run, what went wrong, what did not help, and what is not known.

## From a checkout

```bash
git clone https://github.com/theaiteam-dev/oktopush.git
cd oktopush
bun install
bun run check            # typecheck and tests, no model is called
./oktopush.ts --help     # runs it without installing
bun install -g "$(bun pm pack --quiet --destination /tmp)"
```

The last line installs a copy: run it again after a change. `bun install -g`
with the path of the folder only makes links into the checkout, and the command
changes with every branch you check out there.

The instructions to the model are in [prompts](prompts). The numbers above belong
to the ones that are there now, so a change to them needs a new measurement.
[docs/releasing.md](docs/releasing.md) says how a version gets to npm.

## License

[MIT](LICENSE)
