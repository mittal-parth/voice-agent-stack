/** Read a JSONL golden set and enforce its minimum passing score. */
import { z } from "zod";
import type { EvalExample, Judge } from "./types";

const exampleSchema = z.object({
  id: z.string().min(1),
  prompt: z.string().min(1),
  expected: z.string().min(1),
  actual: z.string().min(1),
});

/** Report malformed dataset lines before any judge requests are sent. */
export function readExamples(jsonl: string) {
  const examples: EvalExample[] = [];
  const ids = new Set<string>();
  for (const [index, line] of jsonl.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    let parsed: EvalExample;
    try {
      parsed = exampleSchema.parse(JSON.parse(line));
    } catch {
      throw new Error(`Invalid JSONL example on line ${index + 1}`);
    }
    if (ids.has(parsed.id)) throw new Error(`Duplicate eval ID on line ${index + 1}`);
    ids.add(parsed.id);
    examples.push(parsed);
  }
  if (!examples.length) throw new Error("The golden set is empty");
  return examples;
}

/** Run the judge and return the case IDs that missed the rubric. */
export async function evaluate(examples: EvalExample[], threshold: number, judge: Judge) {
  if (!examples.length || !Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
    throw new Error("The evaluation requires cases and a threshold between zero and one");
  }
  const failures: string[] = [];
  for (const example of examples) {
    if (!await judge(example)) failures.push(example.id);
  }
  const score = (examples.length - failures.length) / examples.length;
  return { passed: score >= threshold, score, failures };
}
