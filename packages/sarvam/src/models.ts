/** Select a Sarvam Token Factory chat model for each application task. */
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { SarvamModelsConfig } from "./types";

/** Return an AI SDK model selector backed by the configured Sarvam models. */
export function createSarvamModels<Task extends string>({ apiKey, models }: SarvamModelsConfig<Task>) {
  if (!apiKey.trim()) throw new Error("A Sarvam Model API key is required.");

  const provider = createOpenAICompatible({
    name: "sarvam",
    baseURL: "https://api.sarvam.ai/v2",
    apiKey,
  });

  return {
    /** Get the configured chat model for a task. */
    modelFor(task: Task) {
      return provider.chatModel(models[task]);
    },
  };
}
