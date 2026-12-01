"""Architecture: the CLI, the API and the dashboard all share one core; the run store is files; the key lives on the server."""
from scene import Scene

c = Scene("architecture", 1240, 640, "The parts and what talks to what")

W, H = 245, 128
X = [20, 338, 656, 974]
ROW = [80, 270, 440]

c.node(X[0], ROW[0], W, H, "Dashboard", ["Browser app (React)", "Charts, tables, compare", "Only calls /api"], "browser", "action")
c.node(X[1], ROW[0], W, H, "API", ["Hono on Node, port 8790", "Reads runs, starts runs", "Rate limit and allowlist"], "plug", "action")
c.node(X[3], ROW[0], W, H, "Target", ["Docs Support Widget or", "the mock target", "POST /api/chat per case"], "cloud", "input")

c.node(X[0], ROW[1], W, H, "CLI", ["pnpm eval run, compare,", "gate and list", "Exit codes for CI"], "terminal", "action")
c.node(X[1], ROW[1], W, H, "Core", ["Runner, scorers, judge", "Aggregation, comparison", "No web or file code in it"], "module", "action")
c.store(X[2], ROW[1] + 4, W, H - 8, "runs/ folder", ["One JSON file per run", "Validated on load"])

c.node(X[1], ROW[2], W, H, "Judge (optional)", ["Claude model, structured", "verdict per property", "Only with --judge and a key"], "cloud", "input")
c.note(X[2], ROW[2], 563, H, [
    "The key comes from ANTHROPIC_API_KEY, on the server or in the CLI's .env.",
    "The browser never gets it: the dashboard only calls /api.",
    "Without a key, --judge uses the offline heuristic and says so.",
], role="note", title="Where the key lives")

c.link([(X[0] + W, ROW[0] + H / 2), (X[1], ROW[0] + H / 2)])
c.link([(X[1] + W, ROW[0] + H / 2), (X[3], ROW[0] + H / 2)], "core, per case", (X[1] + W + 60, ROW[0] + H / 2 - 12), None)
c.link([(X[1] + W / 2, ROW[0] + H), (X[1] + W / 2, ROW[1])])
c.link([(X[0] + W, ROW[1] + H / 2), (X[1], ROW[1] + H / 2)])
c.link([(X[1] + W, ROW[1] + H / 2), (X[2], ROW[1] + H / 2)])
c.link([(X[1] + W / 2, ROW[1] + H), (X[1] + W / 2, ROW[2])], "verdict", (X[1] + W / 2 + 12, ROW[2] - 18), None)

c.finish("The CLI, the API and the dashboard each use the same core package, which asks the target one case at a time "
         "and scores the answers. Each finished run is one JSON file in the runs folder. The API reads that folder and "
         "starts runs; the dashboard only talks to the API. The optional Claude judge is called from the core, with the "
         "key taken from the server's environment.")
