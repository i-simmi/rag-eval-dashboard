"""Sequence: one case from the question to its scores, in the order the runner calls things."""
from scene import Sequence

s = Sequence("sequence", 1240, 760, "One case, from the question to its scores", [
    ("Runner", "core runTask", "action"),
    ("Target", "POST /api/chat", "input"),
    ("Scorers", "core scorers", "action"),
    ("Judge", "Claude, with --judge", "data"),
    ("Run store", "runs/<id>.json", "data"),
], margin=30, lifeline_end=700)

s.message(0, 1, 170, "ask({question, sessionId?})", 1, mono=True)
s.self_call(1, 200, "answer in the contract shape", 2)
s.message(1, 0, 250, "{answer, citations, refused, usage}", 3, reply=True, mono=True)

s.message(0, 2, 300, "scoreDeterministic(case, answer)", 4, mono=True)
s.message(2, 0, 335, "scores, each with a reason", 5, reply=True)

s.message(0, 3, 385, "judge: groundedness, then correctness", 6, mono=True)
s.message(3, 0, 420, "verdict {score, reason}, usage", 7, reply=True, mono=True)

s.self_call(0, 470, "pass when every score meets its bar", 8)
s.message(0, 4, 540, "append result to the run", 9, mono=True)
s.message(4, 0, 575, "saved", 10, reply=True)

s.note(20, 612, 1200, 100, [
    "Without --judge, steps 6 and 7 are skipped: the case is scored by rules only, and nothing goes to Claude.",
    "A timeout is recorded as an error for this case and is not retried. A connection failure is retried with a growing wait.",
], role="note")

s.finish("UML sequence for one case. The runner asks the target the question and gets the answer with its sources. "
         "The deterministic scorers check the answer. If the judge is on and the answer is not a refusal, the judge "
         "scores groundedness and correctness, one request each. The case passes when every score meets its bar, and "
         "the result is appended to the run file.")
