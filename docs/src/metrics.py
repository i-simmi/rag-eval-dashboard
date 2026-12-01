"""Metrics: what each check looks at, in plain words, and the bar it has to clear."""
from scene import Scene

c = Scene("metrics", 1240, 680, "What each check looks at")

W, H = 245, 128
X = [20, 338, 656, 974]
Y = [80, 230, 380]

c.node(X[0], Y[0], W, H, "Retrieval", ["Did it cite the passage", "the case expects?", "Any-of or all-of. Bar: 1"], "file", "input")
c.node(X[1], Y[0], W, H, "Citation precision", ["Of the passages it cited,", "how many were expected?", "Bar: 1"], "file", "input")
c.node(X[2], Y[0], W, H, "Fact recall", ["How many expected facts", "appear in the answer?", "Text or regex. Bar: 1"], "module", "input")
c.node(X[3], Y[0], W, H, "Forbidden facts", ["Does a forbidden fact appear?", "One hit scores 0", "Bar: 1"], "shield", "input")

c.node(X[0], Y[1], W, H, "Refusal", ["Refused exactly when the", "case says it should?", "Bar: 1"], "shield", "input")
c.node(X[1], Y[1], W, H, "Citation presence", ["A claim with no sources fails.", "An empty answer fails.", "Bar: 1"], "file", "input")
c.node(X[2], Y[1], W, H, "Judge: groundedness", ["Is every claim backed by", "the cited passages?", "Bar: 0.7. Heuristic if no key"], "person", "action")
c.node(X[3], Y[1], W, H, "Judge: correctness", ["Does it give the expected", "facts without contradiction?", "Bar: 0.7. Needs a model"], "person", "action")

c.node(X[0], Y[2], W, H, "Latency and cost", ["Recorded for every case", "and summed per run", "Not pass or fail"], "process", "data")
c.node(X[1], Y[2], W, H, "Pass for a case", ["Every check meets its bar", "Judge checks: 0.7", "Rule checks: all or nothing"], "module", "result")
c.note(X[2], Y[2], 563, H, [
    "Rule checks hold or they do not; one miss fails the case.",
    "Judge scores are the only soft numbers. Errors stay out of the pass rate.",
], role="note", title="How to read it")

c.finish("Nine boxes, one per check, with the bar each must clear. Retrieval, citation precision, fact recall, "
         "forbidden facts, refusal and citation presence are rules. The two judge checks run only with --judge. "
         "Latency and cost are recorded but do not decide pass or fail. A case passes when every check reaches its bar.")
