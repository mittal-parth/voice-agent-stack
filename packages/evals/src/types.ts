/** Contracts for a JSONL golden set and the judge that evaluates it. */
export interface EvalExample {
  id: string;
  prompt: string;
  expected: string;
  actual: string;
}

export type Judge = (example: EvalExample) => boolean | Promise<boolean>;
