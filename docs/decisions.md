# Decisions

Short, dated entries: what I decided, what I considered, and why.

## 2026-12-01: runs are JSON files, not a database

Considered: SQLite through `node:sqlite`, and one JSON file per run.
Chose one file per run in `runs/`. A run is a unit I want to commit, diff in a pull request and read in an
editor. Each file is validated with Zod on read and write, so a damaged file names itself. The cost is that
listing and comparing reads every file; that is fine at tens of runs and I noted it as a limit.

## 2026-12-01: the judge asks one property per request

Considered: one request that returns both groundedness and correctness.
Chose two requests with separate rubrics. A single verdict can hide one property behind the other, and a
separate call makes each score easier to explain. It costs about twice as much per judged case, which at
Haiku prices is small. The rubric version is in the system prompt, so runs judged by different rubrics are
visibly different.

## 2026-12-01: untrusted text is fenced, and an unusable verdict is an error

The answer, the sources and the expected facts go into tags, and any closing tag inside them is escaped.
The judge's own refusal, a cut-off reply and an off-schema verdict each become an error for that criterion.
They are not scored as a failure, so a judge outage does not look like a regression.

## 2026-12-01: a second passage is cited only when it is relevant

Found while running the mock. v2 cited the top two passages whenever both matched at all, so a weak match
sat next to a strong one and citation precision fell. The fix is a relative cutoff: a second passage needs at
least half the best score. The v1 numbers were unchanged by the fix, and v2 went from 68.8% to 75.0%.

## 2026-12-01: the bootstrap is over cases, with a fixed seed

Considered: a t-test on the pass rate, and a bootstrap over repeats.
Chose a paired bootstrap over cases with 2000 resamples and seed 42. The cases are what is paired between two
runs, and the seed keeps the answer the same every time the same two runs are compared. The interval is
reported next to the verdict, so the summary can say "no clear change" when it is true.

## 2026-12-01: errors and skipped cases stay out of the pass rate

A timeout or a dead target is a problem with the test, not a wrong answer. Counting it as a failure would
make a network blip look like a regression. Errors are shown in their own column, and the gate refuses an
aborted run.

## 2026-12-01: one run at a time in the API

The dashboard can start a run, and each run can spend money through the judge. Two runs at once would double
the spend the budget cap is meant to bound. A second request while one is running gets 409. The limit is in
memory and per process; a second API instance would need a shared lock.

## 2026-12-01: progress over SSE on the POST response

Considered: start the run with POST and poll a status endpoint, or open a separate SSE endpoint.
Chose a POST that streams `started`, `progress`, `done` or `error` events on the same response. It needs no
job table and no polling, and a stopped run still leaves its file behind.

## 2026-12-01: a target is any object with `ask`

The Docs Support Widget contract is one adapter, not the product. The core knows nothing about HTTP except
inside that adapter, so tests use a plain object and another system needs only a new adapter.

## 2026-12-01: follow-ups are sent as turns with one session id

The contract has no history field. For a case with history, the runner sends the earlier user turns first,
with one session id, and scores only the final answer. The assistant turns in the dataset are for the reader;
the target writes its own replies, which is what a real user would see.

## 2026-12-01: TypeScript 6 while typescript-eslint is behind

TypeScript 7 is current, but typescript-eslint 8.74 refuses to run under it. I pinned 6.0.3 at the workspace
root and noted the reason in `tsconfig.base.json`. The pin is the first thing to revisit when typescript-eslint
adds support.

## 2026-12-01: the dashboard charts are hand-written SVG

Considered: a charting library. The charts are a line chart with a legend, a hover tooltip and a data table,
which is a small amount of SVG. A library would add weight and a styling problem for two colour modes. The
palette was checked with the validator in light and dark mode; light mode has contrast warnings on four
slots, so every chart also has a table.
