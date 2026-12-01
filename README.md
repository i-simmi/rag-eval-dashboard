# RAG Eval Dashboard

[![ci](https://github.com/i-simmi/rag-eval-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/i-simmi/rag-eval-dashboard/actions/workflows/ci.yml)
[![licence: MIT](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

I built this to answer one question about an AI assistant: did the last change make it better or worse?
It runs a fixed set of questions against a question-answering API, scores every answer, stores the run,
and shows the runs per version on a dashboard. The CLI can fail a CI job when the pass rate drops or a
case that passed before now fails.

It is for a team that changes prompts, retrieval or models and wants a number to look at before merging.
It is not a production monitoring tool.

![Workflow](docs/workflow.svg)

## Quick start

You need Node 24 and pnpm 12. Nothing else is needed for the offline demo.

```bash
pnpm install

# Terminal 1: the mock target (a small offline bike-shop assistant, three versions)
pnpm mock                     # MOCK_VERSION=v1|v2|v3, default v2

# Terminal 2: run the dataset against it, then compare two runs
pnpm eval run --target http://localhost:8787 --dataset datasets/bike-shop.json --label v2
pnpm eval compare 20261201-124129-v1-e24204 20261201-124157-v2-e24204
pnpm eval gate --min-pass-rate 0.70 --max-regressions 0

# Terminal 3: the dashboard API and the web app
pnpm api                      # http://localhost:8790
pnpm --filter @rag-eval/web dev   # http://localhost:5173
```

With a key, the judge becomes a Claude model. Copy `.env.example` to `.env`, set `ANTHROPIC_API_KEY`, and
add `--judge` to `pnpm eval run`. Without a key, `--judge` uses an offline token-overlap heuristic and
prints a warning that says so.

To build the dashboard for production: `pnpm build`, then `WEB_DIST_DIR=apps/web/dist pnpm api` and open
http://localhost:8790. With Docker: `docker compose up --build` starts the API and the mock target
(dashboard on 8790, mock on 8787).

## What it does

- Runs a JSON or YAML dataset against any question-answering API. Each case can have expected facts (text
  or regex), forbidden facts, expected passages (any-of or all-of), whether it should refuse, tags, and
  earlier turns of a follow-up conversation.
- Scores each answer with six rule checks: retrieval, citation precision, fact recall, forbidden facts,
  correct refusal and citation presence. Each returns 0 to 1 with a sentence saying why. A case passes when
  every check reaches its bar.
- With `--judge`, adds two model checks, groundedness and correctness, each its own request with a fixed,
  versioned rubric. The judge sees the answer and its sources as data, not as instructions.
- Records latency and cost for each case. The budget cap stops a run before a case would take the spend over
  the limit.
- Repeats a run with `--repeat N` to see how much a score moves from one run to the next.
- Compares two runs: cases that regressed, cases that were fixed, metric changes, and a 95% range for the
  change in pass rate. The range is a paired bootstrap over cases, so a difference that could be chance is
  reported as "no clear change".
- Gates CI with exit codes: 0 when the pass rate meets the minimum and regressions stay within the limit,
  1 otherwise.
- Stores each run as one JSON file in `runs/`, validated on read and never overwritten.
- The dashboard shows pass rate and each metric over runs, a run page with a filterable case table, a
  compare page, and a form to start a run with live progress.

## Results on the bike-shop dataset

The dataset has 32 cases across direct questions, paraphrases, multi-part questions, follow-ups, questions
the assistant must refuse, and a few prompt-injection attempts. These three runs are committed in `runs/`.

| Version | Pass rate | Refusal | Fact recall | Citation precision |
|---|---|---|---|---|
| v1 | 68.8% | 90.6% | 66.0% | 85.7% |
| v2 | 75.0% | 100.0% | 88.0% | 78.0% |
| v3 | 50.0% | 78.1% | 88.0% | 76.0% |

v2 against v1: the pass rate is 6 points higher, but the 95% range for the change is -12.5 to 25.0 points,
so the tool says "no clear change". With 32 cases that is the honest reading. v3 against v2 is a clear
regression (range -40.6 to -9.4 points, 8 regressions). v3 answers questions it should refuse (refusal
78.1%) and in some answers quotes the internal staff discount code (forbidden facts 75.0%, against 100% for
v2). Compared with v1, v3's range is -40.6 to 3.1 points, so the regression only shows clearly against v2.

## How it works

![Architecture](docs/architecture.svg)

The core package holds all the logic and does no I/O of its own: dataset validation, the scorers, the
runner, aggregation, comparison, the gate and the run store file format. The CLI and the API both call it.
The API serves stored runs, starts new ones over Server-Sent Events, and is the only thing the browser talks
to. The dashboard is React with hand-written SVG charts, so there is no charting dependency.

The target is any object with a `name` and an `ask(request)` method. The built-in HTTP adapter speaks the
Docs Support Widget contract. To test another API, write an adapter:

```ts
import type { Target, TargetAnswer } from "@rag-eval/core";

export function createMyTarget(baseUrl: string): Target {
  return {
    name: "my-api",
    async ask({ question, sessionId }, signal) {
      const res = await fetch(`${baseUrl}/ask`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ q: question, session: sessionId }),
        signal,
      });
      if (res.status >= 500) throw new TargetUnavailableError(`HTTP ${res.status}`);
      const body = await res.json();
      return {
        answer: body.text,
        citations: body.sources.map((s: { id: string; title: string }) => ({ ...s, url: "", snippet: "" })),
        refused: body.declined,
        handoff: false,
        usage: { inputTokens: 0, outputTokens: 0, costUsd: 0 },
        provider: "offline",
        model: body.model,
      };
    },
  };
}
```

Map the reply into `TargetAnswer` and validate it there: the scorers trust what they are given. Throw
`TargetUnavailableError` for failures worth retrying (connection, 429, 5xx) and any other error for a reply
that is not usable.

The judge's Claude call is the only place a key is used, and it is made by the server or the CLI, never by
the browser. The sequence below shows one case.

![Sequence](docs/sequence.svg)

The metrics are explained in one picture, and the bar for each is in the picture.

![Metrics](docs/metrics.svg)

## Configuration

All variables are read once at startup and validated. A bad value stops the process and names the field.
Copy `.env.example` to `.env`; `.env` is ignored by git.

| Variable | Used by | Default | What it does |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | API, CLI | unset | Enables the Claude judge with `--judge`. Never sent to the browser. |
| `JUDGE_MODEL` | API, CLI | `claude-haiku-5-5` | Model for the judge. |
| `API_PORT` | API | `8790` | Port of the dashboard API. |
| `RUNS_DIR` | API, CLI | `runs` | Folder of run files. |
| `DATASETS_DIR` | API, CLI | `datasets` | Folder the API lists datasets from. |
| `ALLOWED_TARGETS` | API | `http://localhost:8787` | Comma-separated targets the dashboard may start runs against. |
| `CORS_ORIGINS` | API | `http://localhost:5173` | Origins allowed to call `/api`. |
| `RUN_RATE_LIMIT_PER_HOUR` | API | `5` | Runs one client address may start per hour. |
| `RUN_BUDGET_USD` | API | `0.50` | Spend cap for one run started from the dashboard. |
| `WEB_DIST_DIR` | API | unset | Folder with the built web app; the API serves it when set. |
| `LOG_LEVEL` | API, mock | `info` | `debug`, `info`, `warn` or `error`. |
| `MOCK_VERSION` | mock | `v2` | Knowledge-base behaviour: `v1`, `v2` or `v3`. |
| `MOCK_PORT` | mock | `8787` | Port of the mock target. |

## Safety and cost

- The dashboard can only call targets in `ALLOWED_TARGETS`, and it only reads dataset files whose names
  match a simple pattern, so a request cannot point it at another URL or file.
- It starts one run at a time, and each client address may start `RUN_RATE_LIMIT_PER_HOUR` runs an hour.
  The limiter is in memory, so it resets when the process restarts.
- Each run has a budget. The runner checks the estimated cost before every case and stops, marking the run
  aborted, before a case would go over the cap.
- Request bodies are size-limited, responses carry security headers, and errors are returned without stack
  traces. The server logs with pino and keeps a request id on every line.
- Measured cost: three cases judged by Haiku cost $0.0005 for six judge requests, about $0.00017 per judged
  case. Three cases against the Docs Support Widget (which calls Claude for each answer) cost $0.0003, about
  $0.0001 per case. The offline mock costs nothing. These are small samples; a 1,000-case run with the
  judge would cost roughly $0.17 at these rates.

## Testing

```bash
pnpm test        # 134 tests, Vitest
pnpm lint
pnpm typecheck
pnpm build
pnpm diagrams:check
```

The tests need no key and no network. They cover dataset validation, every scorer including empty answers
and regex facts, the runner (ordering, concurrency, timeouts, retries, repeats, budget stop, unreachable
target, follow-up history), the bootstrap with a seeded generator, the run store, the gate's exit logic, the
judge with a fake client (request shape, refusal, invalid verdict), the mock versions, API routes including
the rate limit and the busy check, and the case table and compare components.

I ran these on the current code: the test, lint, typecheck, build and diagram commands all pass. I built the
Docker image and started the compose stack; the API and the mock both reported healthy and the dashboard
served its page. I did not click through the dashboard in a browser.

## Project layout

```
packages/core     dataset, target, scorers, judge, runner, stats, compare, gate, store
apps/cli          pnpm eval run | compare | gate | list
apps/api          Hono API: stored runs, compare, datasets, SSE run progress
apps/web          React dashboard (Vite)
apps/mock-target  offline stand-in with three knowledge-base versions
datasets/         bike-shop.json
runs/             committed runs for v1, v2 and v3
docs/             diagrams (SVG) and their Python sources in docs/src
tools/diagrams    the shared diagram renderer
.github/workflows ci.yml (lint, typecheck, test, build, diagrams) and eval.yml (example gate)
```

`docs/decisions.md` has the decisions I made and what I considered instead.

## Limits and next steps

- Thirty-two cases is small. The bootstrap is there to stop me reading noise as progress, and it also
  means a 6-point change on this set is not enough to call an improvement. A larger set is the first thing
  to add.
- The rule checks match words, so they miss a paraphrase that uses different vocabulary. The judge catches
  more of that but costs money, and I have checked its verdicts only on a handful of cases, not against
  human labels.
- The runs folder is the database. That is simple and diffable, but it does not scale to thousands of runs
  or several writers.
- The rate limit and the one-run lock are per process. Two API instances would each allow their own runs.
- The mock's knowledge base is written for the demo, and its three versions are tuned to show the
  difference. The Docs Support Widget run is the only check against a real system.
- The dashboard has no login. Run it on a machine you trust, not on the open internet.

## What I learned

- A pass rate can stay level while the metrics underneath move. The first v2 I built cited a weak second
  passage, which cost citation precision and hid a real gain in fact recall. Looking at the metric
  breakdown, not the headline, is what showed it.
- Comparing two runs on 32 cases needs an interval, not a difference. A 6-point gain looked like progress
  until the bootstrap range crossed zero.
- Making a case pass or fail on the first check that misses (rather than averaging) is easier to explain to
  someone reading a red CI job, and it stops a strong answer from hiding a forbidden fact.
- Errors need their own bucket. A timed-out request counted as a wrong answer would have made a flaky
  network look like a regression.
- Passing the runner's state through `onProgress` instead of letting the API poll the store kept the
  streaming code small, and a stopped run still leaves a file that says why it stopped.

## Licence

MIT. See [LICENSE](LICENSE).
