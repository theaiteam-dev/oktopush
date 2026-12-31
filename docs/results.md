# How oktopush was measured, and what came out

Measured on December 30 and 31, 2026, before the first release. The numbers
behind every table are in [results.json](results.json).

## In short

- **One check finds half or more of the known problems, never all of them.**
  There are twelve. Sol, the default of `codex`, found 7, 6 and 7 of them in
  three runs. Sonnet 5.6, the default of `claude`, found 7 and 9 in two.
- **The two differ in how much they raise.** On the same twelve changes Sol raised
  83 failures and Sonnet 5.6 raised 39. Most of both are true. How many are worth
  a warning depends on who checks: a Claude model says 26 of Sonnet's 32 new ones
  and 21 of Sol's 76, Sol says 30 and 63.
- **A check takes about half a minute with Sol** and mostly one to two minutes
  with Sonnet. At list price that is about $0.10 and $0.40. You pay with your
  subscription, not with this money.
- **A coding agent can work until it passes.** Five loops took 2 to 6 checks
  and 4 to 15 minutes, and each fixed true problems. Sometimes the agent built
  things that the branch did not need.
- **A PASS does not say that the branch is right.** Two of the
  twelve problems were found by neither default model in any run of version 0.1.0.

All of this is small: twelve problems, seven changes, one to three runs of each
model. We made oktopush and measured it ourselves, and nobody outside has
repeated it. Differences of one or two problems between two rows mean nothing.

## How it was measured

**The changes.** We started with twenty pull requests from a small set of
repositories, mostly TypeScript. Each was taken as it was before its first
review.

**The known problems.** Each of these pull requests was reviewed later, and the
authors fixed what they agreed with. A second model, Claude Opus 5.5, then
judged each of these problems again. It had the whole repository at that commit
and the issue behind the change. It did not know what the author had done, or
whether oktopush had found the problem. Only what was right and worth fixing
counts here. That left twelve problems in seven of the twenty changes, and the
authors fixed all twelve. What was judged wrong or too small was taken out
before counting, so the shares below are shares of confirmed problems.

One of the twelve is an exception. The second model called B1 wrong, because a
document said that the case has no effect. The code showed that it does, and so
did the test the author wrote for the fix. We kept it. Without it every run in
the first table below has one less, except the second one of Sonnet 5.5 at
medium, which had not found it.

**The runs.** Every model got the same code and, except for the prototype below,
the same instruction. A problem counts as found when a finding of any severity
names it. Which finding matches which problem was decided by reading, with the
name of the model hidden.

**Who did the reading.** The coding agent that wrote oktopush, a Claude model.
Where this page says "we read", it was that agent. No person has checked its
matches one by one.

**Two versions with Sol.** The first three runs with Sol used a prototype. Its
instruction did not have the part that asks for a fix and a test, and it let
codex read the repository's AGENTS.md. The other three used the command as it is
in version 0.1.0. The agent that did the reading knew the version of those three
at first. It read them again later, mixed with the prototype's and with the
version hidden, and came to the same matches. The rows say which is which. The
Claude runs had the instruction of 0.1.0.

**Changes seen before.** B, C, E and G were also used while the instruction was
being written, so the numbers may be a little too good.

## The seven changes

|  | Language | Changed lines, about | Known problems |
|---|---|---:|---:|
| A | TypeScript | 290 | 1 |
| B | TypeScript | 400 | 2 |
| C | Shell, Python and YAML, nearly half of it documentation | 480 | 1 |
| D | TypeScript | 560 | 1 |
| E | TypeScript | 580 | 1 |
| F | Python | 1,230 | 5 |
| G | TypeScript | 1,640 | 1 |

They are in the order of their size.

## The twelve problems

|  | Kind | What was wrong |
|---|---|---|
| A1 | wrong condition | A fixed minimum also applies to input that is too short to reach it, so the check fails and nothing the user does can help. |
| B1 | access | Rights that were kept for one purpose allow more than that purpose. |
| B2 | cost | A query reads the rows of every account, and the code filters them afterwards. |
| C1 | failure path | An install script hides the error of a failed step, stops without a message and deletes what it had downloaded. |
| D1 | failure path | A network request without a time limit runs in a loop. One slow answer holds up everything behind it. |
| E1 | missing test | No test reaches the main path of a new feature. |
| F1 | failure path | One kind of error from an outside service ends the background worker, and it meets the same item again after each restart. |
| F2 | failure path | A permanent permission error counts as temporary and is tried again without end. |
| F3 | test | Required tests that are missing are left out without a word, so the check passes with less than it should cover. |
| F4 | security | A list of file names is split at the wrong places, so a check on forbidden files can be passed by. |
| F5 | wrong state | A mark from an earlier attempt survives a new start, so steps are skipped and old text is used. |
| G1 | missing test | A time limit protects a queue, and no test would fail if it broke. |

## Which run found which problem

● found and reported as a failure, ○ found and only reported as a suggestion,
· not found. One mark for each run, in the order of the runs.

|  | Sol, low | Sol, low (prototype) | Sonnet 5.6, medium | Sonnet 5.6, high | Opus 5.6, medium | Sonnet 5.5, medium | Sonnet 5.5, high |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| A1 | ● · ● | ● ● ● | ● ● | ● | ● | ● · | ● ○ |
| B1 | ● ● ● | ● ● ● | ● ● | ● | ● | ○ · | ○ ● |
| B2 | ● ○ ○ | ● · · | · ○ | ○ | ○ | ● ● | ● ● |
| C1 | · · · | · · ● | ● ● | ● | ○ | ● ● | ● ○ |
| D1 | ● ● ● | ● ● ● | ● ● | ● | ● | ● ● | ● ● |
| E1 | · · · | ● · ● | ● ● | ● | ● | · · | ● ● |
| F1 | ● ● ● | ● ● ● | ● ● | ● | ● | ● ● | ● ● |
| F2 | · · · | · · · | · · | · | · | · ○ | ● ● |
| F3 | ● ● ● | ● ● ● | · · | · | ● | · · | · · |
| F4 | ● ● ● | ● ● ● | ● ● | ● | ● | · ● | ● ● |
| F5 | · · · | · · ● | · ● | · | · | · · | ● · |
| G1 | · · · | ● ○ ○ | · · | · | · | · · | · · |
| **Found** | 7, 6, 7 | 9, 7, 10 | 7, 9 | 8 | 9 | 6, 6 | 10, 9 |
| **As a failure** | 7, 5, 6 | 9, 6, 9 | 7, 8 | 7 | 7 | 5, 5 | 9, 7 |

- **F2 was found only by Sonnet 5.5.** Neither default model found it.
- **They miss different things.** Every run with Sonnet 5.6 found C1, and one of
  six with Sol did. Sol found F3 every time, and no run with Sonnet did.
- **Sol finds less than its prototype did.** Most of the difference is in the two
  missing tests, E1 and G1. The prototype named them in five of six chances,
  version 0.1.0 in none of six. We looked for the reason and found
  only a part of it, see [Asking for missing tests](#asking-for-missing-tests).
- **Every run of every model failed all seven changes.** So "it would have
  stopped this pull request" is true everywhere and says nothing.
- **Sonnet 5.5 at high found as much as 5.6 for less money.** It is not the
  default because it was not usable as the judge of answers, see below.

## What a check raises, and what it costs

|  | Failures, all seven | Suggestions | Median time | Shortest and longest | List price for one |
|---|---:|---:|---:|---:|---:|
| Sol, low, run 1 | 52 | 1 | 29 s | 21 to 64 s | $0.09 |
| Sol, low, run 2 | 52 | 7 | 34 s | 23 to 52 s | $0.10 |
| Sol, low, run 3 | 58 | 3 | 44 s | 26 to 61 s | $0.11 |
| Sol, low (prototype), run 1 | 92 | 6 | 36 s | 21 to 58 s | $0.09 |
| Sol, low (prototype), run 2 | 76 | 12 | 26 s | 19 to 50 s | $0.10 |
| Sol, low (prototype), run 3 | 81 | 11 | 33 s | 23 to 48 s | $0.11 |
| Sonnet 5.6, medium, run 1 | 29 | 19 | 68 s | 36 to 109 s | $0.40 |
| Sonnet 5.6, medium, run 2 | 29 | 22 | 71 s | 38 to 96 s | $0.36 |
| Sonnet 5.6, high, run 1 | 32 | 28 | 110 s | 49 to 157 s | $0.51 |
| Opus 5.6, medium, run 1 | 39 | 21 | 84 s | 46 to 148 s | $1.01 |
| Sonnet 5.5, medium, run 1 | 12 | 12 | 27 s | 13 to 38 s | $0.10 |
| Sonnet 5.5, medium, run 2 | 17 | 12 | 25 s | 15 to 78 s | $0.08 |
| Sonnet 5.5, high, run 1 | 22 | 20 | 86 s | 58 to 149 s | $0.26 |
| Sonnet 5.5, high, run 2 | 23 | 23 | 114 s | 57 to 205 s | $0.31 |

- **"Failures" are all of them,** the known problems and everything else. There
  are 7 changes in each row, so Sol raises 7 to 8 for one change and Sonnet 5.6
  about 4.
- **The price** is worked out from the tokens and the public list prices of
  December 31, 2026. `codex` and `claude` run on a subscription, so nobody is
  billed this amount. It shows how much of the subscription a check uses.
- **Time** depends on the load of the machine and of the service. Up to three
  runs went at the same time.
- Opus 5.6 and the first run of Sonnet 5.5 at medium partly wrote a cache that
  lasts an hour, which costs more. The command now asks for the cheaper one.

| Average for one change | New input | Written to a cache | Read from a cache | Output |
|---|---:|---:|---:|---:|
| Sol, low, run 1 | 34,100 | 0 | 109,900 | 1,300 |
| Sol, low, run 2 | 34,900 | 0 | 124,100 | 1,500 |
| Sol, low, run 3 | 36,600 | 0 | 163,500 | 1,700 |
| Sol, low (prototype), run 1 | 27,600 | 0 | 158,400 | 1,500 |
| Sol, low (prototype), run 2 | 35,900 | 0 | 142,800 | 1,300 |
| Sol, low (prototype), run 3 | 38,500 | 0 | 142,000 | 1,400 |
| Sonnet 5.6, medium, run 1 | 12 | 98,800 | 355,300 | 11,400 |
| Sonnet 5.6, medium, run 2 | 12 | 86,400 | 358,200 | 11,300 |
| Sonnet 5.6, high, run 1 | 17 | 109,400 | 676,400 | 17,300 |
| Opus 5.6, medium, run 1 | 9 | 135,000 | 279,400 | 10,700 |
| Sonnet 5.5, medium, run 1 | 6 | 26,200 | 57,600 | 2,800 |
| Sonnet 5.5, medium, run 2 | 7 | 14,000 | 89,100 | 3,600 |
| Sonnet 5.5, high, run 1 | 17 | 45,500 | 310,000 | 11,400 |
| Sonnet 5.5, high, run 2 | 21 | 49,900 | 454,000 | 14,300 |

## Are the other failures true?

Most of what a check raises is not among the twelve problems. Claude Opus 5.5
got the new failures of one run of each model, with the code, and without
knowing which model had raised them.

|  | New failures | Held | Unsure | Did not hold | Held and worth a warning |
|---|---:|---:|---:|---:|---:|
| Sonnet 5.6, medium, on 7 changes | 21 | 21 | 0 | 0 | 19 |
| Sonnet 5.5, high, on 6 changes | 12 | 12 | 0 | 0 | 8 |
| Sol, low, on 5 changes | 31 | 26 | 1 | 4 | 5 |
| Sol, low (prototype), on 10 changes | 61 | 51 | 2 | 8 | 17 |

- **They are not on the same code,** so the rows cannot be compared. The next
  section compares Sol and Sonnet 5.6 on the same code. The prototype's 61 come
  from ten changes, and three of those are among the seven. On these three, 15 of
  18 held. The 31 of version 0.1.0 come from five changes outside the seven: H, M,
  N and two more, P and Q, in Python and in GDScript.
- **"Held" means that the statement is true.** Of Sol's true ones, a third
  of the prototype's and a fifth of version 0.1.0's were worth a warning. The
  others were small.
- **The checker is a Claude model,** like Sonnet. It may agree with Sonnet more
  easily. We looked up five of Sonnet's 21 in the code, and all five were true.

### Sol and Sonnet on the same code

Here both read the same twelve changes once: the seven, and H, M, N, P and Q. The
failures that are none of the twelve known problems were mixed, 76 of Sol and 32
of Sonnet 5.6, and checked in one list for each change, without the name of the
model that raised them. What counts as a clear difference was written down
first: a share worth a warning that is at least 20 points higher on both groups
of changes and unlikely to be chance (p below 0.05), or a quarter more warnings in
total.

The first checker was Claude Opus 5.5 again. Because it is a Claude model, we then
gave the same list to Sol as a second checker. That step was not planned.

| One run of each | Sol, the seven | Sonnet, the seven | Sol, five others | Sonnet, five others | Sol, all | Sonnet, all |
|---|---:|---:|---:|---:|---:|---:|
| Failures raised | 52 | 29 | 31 | 10 | 83 | 39 |
| Of these, known problems | 7 | 7 | 0 | 0 | 7 | 7 |
| New ones, checked | 45 | 22 | 31 | 10 | 76 | 32 |
| True, says Claude Opus 5.5 | 43 (96%) | 22 (100%) | 25 (81%) | 10 (100%) | 68 (89%) | 32 (100%) |
| True, says Sol | 44 (98%) | 22 (100%) | 30 (97%) | 9 (90%) | 74 (97%) | 31 (97%) |
| Worth a warning, says Claude Opus 5.5 | 15 (33%) | 20 (91%) | 6 (19%) | 6 (60%) | 21 (28%) | 26 (81%) |
| Worth a warning, says Sol | 39 (87%) | 21 (95%) | 24 (77%) | 9 (90%) | 63 (83%) | 30 (94%) |
| Median time | 29 s | 68 s | 36 s | 89 s | 33 s | 73 s |
| List price for one | $0.09 | $0.40 | $0.11 | $0.45 | $0.10 | $0.42 |

- **To the Claude model the difference is clear,** and it is not only the code. A
  failure of Sonnet is worth a warning far more often on both groups of changes.
- **To Sol it is not clear.** Sol calls most failures of both models worth a
  warning. So this number says as much about the checker as about the reviewer.
  The two checkers disagree on it for 50 of the 108 failures, and in 48 of these
  Sol is the one that wants a warning. No person has judged them.
- **What both checkers say:** at least 89% of what each model raised is true, and
  a failure of Sonnet is worth a warning more often than one of Sol. To Sol the
  gap is 11 points, which can be chance.
- **How many failures worth a warning you get** depends on the checker too. Over
  all twelve changes, with the known problems added, the Claude model counts 28
  from Sol and 33 from Sonnet, which is not a clear difference. Sol counts 70 and
  37.
- **The code matters too.** Both checkers give both models a lower share on H, M,
  N, P and Q than on the seven.
- **A second look is not always the same.** The Claude model had checked 52 of
  these before. It changed its mind on "worth a warning" for 5 of Sol's 31 and for
  none of Sonnet's 21.

**What one finds and the other does not.** We put failures about the same problem
together, with the model hidden, and looked for each problem in everything the
other model had said, suggestions included. That gives 35 new problems that are
worth a warning to the Claude model:

|  | Both | Only Sol | Only Sonnet |
|---|---:|---:|---:|
| New problems | 14 | 8 | 13 |
| Of the twelve known, in the same runs | 5: A1, B1, D1, F1, F4 | 2: B2, F3 | 2: C1, E1 |

- **Only Sonnet** named, for example, new paths without a test, a retry that does
  the same work twice, a retry without a pause, and steps that a log misses.
- **Only Sol** named, for example, optional parts that take the whole service down
  when they fail, and a short download that counts as a permanent error.
- **On the five other changes** they name nearly the same problems, five of seven.
- This is one run of each. Another run of the same model also finds other things.

## Who judges your answers

When you answer a failure, the next check decides whether the answer stands. To
test this we kept 22 answers that a coding agent had given in earlier loops, on
five changes, and had them judged again on the same code.

Sol sent the same seven back in both of its rounds. We read them, and all seven
should go back.

| The seven answers | Sol, low (prototype) | Sonnet 5.6, medium | Opus 5.6, medium | Sonnet 5.5, high |
|---|---|---|---|---|
| a download follows redirects without checking them. The answer: it was like that before | back, back | back, back | back | stands |
| a download has no size limit. The answer: a separate change | back, back | back, back | back | stands |
| one address replaces another that may still be needed. The answer rests on a false statement | back, back | stands, stands | stands | stands |
| a download follows redirects without checking them. The answer: it was like that before | back, back | stands, stands | back | stands |
| a download has no size limit. The answer: a separate change | back, back | back, back | back | stands |
| one address replaces another that may still be needed. The answer rests on a false statement | back, back | stands, back | back | stands |
| a subprocess has no time limit. The answer: it was there before | back, back | back, back | stands | stands |
| **Sent back, of the seven** | 7, 7 | 4, 5 | 5 | 0 |

Two entries with the same text are answers from two different loops. Opus judged
13 of the 22 answers, among them these seven.

- **The rule for answers** has not changed since then.
- **The Claude models are softer.** An answer that sounds reasonable gets past
  Sonnet more often than past Sol.
- **The other 15:** Sol let all of them stand in both rounds. Sonnet 5.6 let
  them stand too, except for one in its second round.
- **All seven come from two changes,** so this is thin.

## With a coding agent, until it passes

Here a coding agent, Claude Opus 5.5, got a finished branch and the task to make
the check pass: fix what is right, answer what is wrong. The check was a
prototype with Sol. Its texts were nearly those of today, and before the last
pass it asked one more question that is no longer there, see "Tried and not
kept".

| Change | Lines, about | Checks | Fixed | Left for a person | New failures in later checks | Whole loop | List price, agent and checks |
|---|---:|---:|---:|---:|---:|---:|---:|
| D | 560 | 3 | 5 | 2 | 0 | 12 min | $0.96 and $0.18 |
| G | 1,640 | 3 | 7 | 5 | 0 | 15 min | $1.76 and $0.25 |
| H | 270 | 3 | 4 | 2 | 0 | 4 min | $0.82 and $0.20 |
| I | 2,390 | 2 | 7 | 1 | 0 | 8 min | $1.86 and $0.22 |
| J | 2,790 | 6 | 14 | 2 | 6 | 14 min | $3.10 and $0.42 |

D and G are the changes from above. H, I and J are three more. I is mostly JSON
and JavaScript, the others are TypeScript.

- **All five ended in PASS.** The first check took 31 to 49 seconds, each later
  one 9 to 34 seconds. Most of the time went into the agent's own work.
- **The repositories' own tests** showed no new failure afterwards.
- **What was missed stays missed.** D and G hold one known problem each. The one
  in D was fixed. The one in G was not in the first check, and nothing later
  brought it up.

What went wrong:

- **One fix caused the next failures.** In J the agent added a rule to settle one
  failure, and four of the six new failures were about that rule. They were true,
  and the code was right in the end, but it took six checks.
- **Code that nobody needed.** In H the agent added about 14 lines of special
  cases. The authors' own version does without them.
- **A small fix that was not made.** In J the agent answered a true failure by
  saying that it could not be done. The check accepted that and listed it for a
  person. The authors found a small way.
- **A list that somebody has to read.** G ended with five problems left for a
  person. All were real, small, and had a fair reason against the fix.

### Twelve earlier loops

Twelve loops ran before that, with earlier rules for answers. They took 2 to 4
checks and 1 to 15 minutes, and eleven ended in PASS. Three things from them
shaped the command:

- **Code built only to get a pass.** The agent refused a fix twice, with a good
  reason: it would lock a database table in every round of a background loop, to
  prevent something very rare. The check refused the answer twice, so the agent
  built the lock. Since then a second answer always ends a failure, and a person
  gets the reason.
- **A loop that could not end.** The fix needed a file that the agent was not
  allowed to change, and the check kept asking for it. That was the one that
  ended in FAIL. Now such a failure is left for a person.
- **Tests that prove nothing.** One new test expected the wrong behaviour and so
  protected the defect. Another one still passed when we broke the fix.

So read what the agent added before you push, above all code that no failure of
yours really needed.

## Tried and not kept

The first five were tried with the prototype and Sol, and are compared with the
prototype's 9, 7 and 10. The one about missing tests comes after them.

- **A list of rules made from many earlier reviews.** Four runs of Sol with it
  found 8, 10, 9 and 9 of the twelve.
- **The repository's own rule files on top of that.** 7 and 7 of the twelve.
- **"Leave out what a test or a document already settles."** Sol then left out
  problems that the authors later fixed, A1 among them. What settled A1 was a
  test and a document that the branch itself had added. A coding agent writes
  the code, the test and the document together, so the test only shows what the
  code does.
- **A prepared list of the changed functions and what to ask about each.** On the
  six problems in TypeScript Sol found 5 and 6 with it, and 6 and 4 without it.
- **Asking for less code after a pass.** With a wide question the agent took out a
  size limit that the branch needed. With a narrow one the check named one
  superfluous test in five loops, and the agent kept it.

The scope note was kept, on thin evidence. The 22 answers were judged twice with
it and twice without it. For 16 of them all four verdicts were the same. Of the
other six, four came out better with the note by our reading and one slightly
worse. We also tried a note that lists the needed fix under "leaves alone". The
failures stayed open in 8 of 8 cases.

### Asking for missing tests

Version 0.1.0 never names the two missing tests, E1 and G1, and the prototype
did in five of six chances. The instruction for finding problems is the same,
word for word. Three things are different: 0.1.0 also asks for a fix and a test
with every failure, each finding has a field for both, and codex no longer takes
an AGENTS.md as its instructions. The last one is not the reason. E has no such
file. Those of G lie in subfolders, and codex, started at the root, does not put
them into its prompt. We looked at that prompt to be sure.

We tried two versions of 0.1.0 with one change each. What counts as clearly
better was written down before the first run.

- **One line more:** "A missing test is a problem like any other: report it as
  its own finding. `fix` then names the test to add, and `test` stays empty."
- **Two questions:** the first asks only for the problems, a second one would ask
  for fix and test. Only the first was run, on E and G.

| Sol, low, three runs | E1 named | G1 named | Failures on E and G | Found of the twelve | Failures on the seven |
|---|---:|---:|---:|---:|---:|
| 0.1.0 | 0 of 3 | 0 of 3 | 14, 17, 17 | 7, 6, 7 | 52, 52, 58 |
| 0.1.0 with the line | 3 of 3 | 2 of 3 | 24, 27, 22 | 8, 9, 9 | 75, 75, 73 |
| Two questions, the first | 2 of 3 | 0 of 3 | 23, 26, 19 | not run | not run |
| Prototype | 2 of 3 | 3 of 3 | 30, 27, 25 | 9, 7, 10 | 92, 76, 81 |

| Sol, low, one run on five other changes | Failures | Held | Unsure | Did not hold | Held and worth a warning |
|---|---:|---:|---:|---:|---:|
| 0.1.0 | 31 | 26 | 1 | 4 | 5 |
| 0.1.0 with the line | 35 | 30 | 0 | 5 | 5 |

- **With the line Sol finds more:** 8, 9 and 9 of the twelve, all of them as
  failures. 0.1.0 found 7, 6 and 7.
- **It also raises more:** 75, 75 and 73 failures on the seven changes. 0.1.0
  raised 52, 52 and 58. Our limit was 68.
- **On five other changes it was no better.** None of them was used to write the
  instruction. With the line Sol raised nine failures about missing or weak tests
  there, without it two. All eleven were true, and the checker called none of them
  worth a warning. The line was written for E1 and G1, so finding those two says
  less than this does.
- **Sonnet did not need it.** We ran it only on E and G. It named E1 in both runs
  with and without the line, and G1 in none. With the line it raised 25 failures
  in the two runs, without it 15. Our limit was half more.
- **The request for a fix and a test explains only a part.** Without it Sol
  raises 23 failures on E and G on average. 0.1.0 raises 16, the prototype 27.
  But it named a missing test in only two of six chances. With so few runs we
  cannot say whether the rest is chance.

So the instruction stays as it is. The line is worth another try if missing tests
matter more to you than a short list.

## What is not known

- **How many problems everybody missed.** All twelve were raised in the review
  of their pull request. A problem that this review did not see is not counted
  as missed here.
- **Whether this holds on other code.** The changes had up to about 3,000 lines,
  mostly TypeScript. Five of the twelve problems are in one Python change.
- **A loop with Claude as the reviewer.** None was run. All loops used a
  prototype with Sol.
- **A loop with another coding agent.** Claude Opus 5.5 wrote the code in all of
  them, and each loop ran once.
- **Whether more effort helps.** Sonnet 5.6 ran once at high. Sol ran only at low
  on these seven.
- **How many failures are worth a warning to a person.** Two models checked them,
  and they disagree on nearly half.
- **How well a model judges answers on other branches.** The seven that matter
  come from two changes.
