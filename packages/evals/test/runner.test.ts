/** Verify dataset validation and the evaluation threshold. */
import { expect, it } from "vitest";
import { evaluate, readExamples } from "../src/runner";

const cases = [
  { id: "a", prompt: "Question one", expected: "yes", actual: "yes" },
  { id: "b", prompt: "Question two", expected: "no", actual: "yes" },
];

it("reports failures and enforces the threshold", async () => {
  await expect(evaluate(cases, 0.75, ({ expected, actual }) => expected === actual))
    .resolves.toEqual({ score: 0.5, passed: false, failures: ["b"] });
});

it("rejects malformed or duplicate JSONL rows", () => {
  expect(() => readExamples("{}")).toThrow("line 1");
  expect(() => readExamples([cases[0], cases[0]].map((item) => JSON.stringify(item)).join("\n")))
    .toThrow("Duplicate");
});
