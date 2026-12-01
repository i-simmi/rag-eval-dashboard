import { describe, expect, it } from "vitest";
import { DatasetError, hashText, parseDatasetText } from "./dataset.ts";

const minimal = {
  name: "demo",
  cases: [{ id: "a-1", question: "What is the refund window?" }],
};

describe("parseDatasetText", () => {
  it("applies defaults for optional fields", () => {
    const ds = parseDatasetText(JSON.stringify(minimal), "json");
    const c = ds.cases[0]!;
    expect(c.expectedFacts).toEqual([]);
    expect(c.forbiddenFacts).toEqual([]);
    expect(c.shouldRefuse).toBe(false);
    expect(c.tags).toEqual([]);
    expect(c.history).toEqual([]);
  });

  it("reads the same format from YAML, including regex facts", () => {
    const yaml = `
name: demo
cases:
  - id: refund
    question: How long is the refund window?
    expectedFacts:
      - "14 days"
      - regex: "\\\\b14\\\\b"
        flags: i
    expectedCitations:
      anyOf: [returns-policy#refund-window]
    tags: [direct]
`;
    const ds = parseDatasetText(yaml, "yaml");
    expect(ds.cases[0]!.expectedFacts).toHaveLength(2);
    expect(ds.cases[0]!.expectedCitations?.anyOf).toEqual(["returns-policy#refund-window"]);
  });

  it("reports every problem with its path", () => {
    const bad = {
      name: "demo",
      cases: [
        { id: "Bad Id", question: "" },
        { id: "ok", question: "fine", expectedCitations: {} },
      ],
    };
    let message = "";
    try {
      parseDatasetText(JSON.stringify(bad), "json");
    } catch (err) {
      message = (err as Error).message;
    }
    expect(message).toContain("cases.0.id");
    expect(message).toContain("cases.0.question");
    expect(message).toContain("cases.1.expectedCitations");
  });

  it("rejects duplicate case ids", () => {
    const dup = {
      name: "demo",
      cases: [
        { id: "same", question: "one" },
        { id: "same", question: "two" },
      ],
    };
    expect(() => parseDatasetText(JSON.stringify(dup), "json")).toThrow(/duplicate case id "same"/);
  });

  it("rejects a regex with an unknown flag", () => {
    const ds = {
      name: "demo",
      cases: [{ id: "x", question: "q", expectedFacts: [{ regex: "a", flags: "z" }] }],
    };
    expect(() => parseDatasetText(JSON.stringify(ds), "json")).toThrow(DatasetError);
  });

  it("rejects unknown keys so a misspelt field is not silently ignored", () => {
    const ds = { name: "demo", cases: [{ id: "x", question: "q", expectedFact: ["typo"] }] };
    expect(() => parseDatasetText(JSON.stringify(ds), "json")).toThrow(/cases\.0/);
  });

  it("rejects a dataset with no cases and malformed JSON", () => {
    expect(() => parseDatasetText('{"name":"x","cases":[]}', "json")).toThrow(DatasetError);
    expect(() => parseDatasetText("{not json", "json")).toThrow(/could not parse json/);
  });
});

describe("hashText", () => {
  it("is a stable SHA-256 of the exact text", () => {
    expect(hashText("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(hashText("abc")).not.toBe(hashText("abc\n"));
  });
});
