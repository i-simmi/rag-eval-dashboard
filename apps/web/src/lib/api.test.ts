import { describe, expect, it } from "vitest";
import { parseFrame } from "./api.ts";
import { parseRoute } from "./route.ts";

describe("parseFrame", () => {
  it("reads a progress frame", () => {
    const event = parseFrame('event: progress\ndata: {"done":2,"total":33,"caseId":"refund-window","status":"scored","passed":true}');
    expect(event).toEqual({ type: "progress", done: 2, total: 33, caseId: "refund-window", passed: true });
  });

  it("reads the final frame with the run id", () => {
    expect(parseFrame('event: done\ndata: {"id":"20261201-v2","status":"complete","passRate":0.75}')).toEqual({
      type: "done",
      id: "20261201-v2",
      status: "complete",
      passRate: 0.75,
    });
  });

  it("reads an error frame and ignores frames with no event name", () => {
    expect(parseFrame('event: error\ndata: {"message":"busy"}')).toEqual({ type: "error", message: "busy" });
    expect(parseFrame('data: {"x":1}')).toBeNull();
  });
});

describe("parseRoute", () => {
  it.each([
    ["", { name: "dashboard" }],
    ["#/", { name: "dashboard" }],
    ["#/runs/abc-1", { name: "run", id: "abc-1" }],
    ["#/compare?a=one&b=two", { name: "compare", a: "one", b: "two" }],
    ["#/start", { name: "start" }],
    ["#/nowhere", { name: "missing" }],
  ])("reads %s", (hash, expected) => {
    expect(parseRoute(hash)).toEqual(expected);
  });
});
