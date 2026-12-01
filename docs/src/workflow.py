"""Workflow: from a dataset to a stored run, a dashboard and a CI gate, with the three places it stops."""
from scene import Scene

c = Scene("workflow", 1240, 590, "From a test set to a gate decision")

W, H = 245, 128
X = [20, 338, 656, 974]
TOP, LOW = 80, 290

c.node(X[0], TOP, W, H, "A dataset file", ["Questions, expected facts", "and passages, checked first", "datasets/*.json"], "file")
c.node(X[1], TOP, W, H, "Ask every case", ["One request per case", "Timeout, retries, concurrency", "Target: any adapter"], "plug", "action")
c.node(X[2], TOP, W, H, "Score each answer", ["Deterministic checks, 0 to 1", "Optional judge with --judge", "Reasons kept with each score"], "process", "action")
c.node(X[3], TOP, W, H, "Store the run", ["One JSON file in runs/", "Summary and every result", "Validated on load"], "file", "data")

c.node(X[3], LOW, W, H, "Dashboard", ["Runs over time, cases,", "compare two runs", "Reads through the API"], "browser", "action")
c.node(X[2], LOW, W, H, "Compare runs", ["Regressions and fixes", "95% range on the change"], "process", "action")
c.node(X[1], LOW, W, H, "CI gate", ["Pass rate and regressions", "Exit 1 fails the job"], "shield", "action")
c.node(X[0], LOW, W, H, "A person decides", ["Reads the reasons", "Fixes the target or accepts"], "person", "data")

mid_top, mid_low = TOP + H / 2, LOW + H / 2
for i, label in enumerate(["cases", "scores", "saved"]):
    c.link([(X[i] + W, mid_top), (X[i + 1], mid_top)], label, (X[i] + W + 36, mid_top - 12), None)
    c.step(X[i] + W + 36, mid_top + 24, i + 1)
c.link([(X[3] + W / 2, TOP + H), (X[3] + W / 2, LOW)], "read", (X[3] + W / 2 + 44, 252), None)
c.step(X[3] + W / 2 - 24, 248, 4)
for n, (i, label) in enumerate([(3, "shown"), (2, "compared"), (1, "gated")], start=5):
    c.link([(X[i], mid_low), (X[i - 1] + W, mid_low)], label, (X[i] - 36, mid_low - 12), None)
    c.step(X[i] - 36, mid_low + 24, n)

c.note(20, 458, 1200, 112, [
    "Budget cap: before a case, the runner checks that its estimated cost fits under --budget. If not, the rest are skipped and the run is saved as aborted.",
    "Target unreachable: three connection failures in a row stop the run. The run is saved as aborted with the reason.",
    "Gate fails: below --min-pass-rate, or more regressions than --max-regressions. The command exits 1, so the CI job goes red.",
], title="Three places the flow stops, by design")

c.finish("Steps 1 to 4 run a dataset against the target, score every answer and save the run as one JSON file. "
         "From the file, the dashboard shows runs over time and comparisons, and the CI gate reads the latest run and "
         "the one before it. A budget cap, a target that cannot be reached, or a failing gate stops the flow.")
