/** Verify the AI SDK chat request generated for each configured task. */
import { generateText } from "ai";
import { http, HttpResponse } from "msw";
import { setupServer } from "msw/node";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createSarvamModels } from "../src/models";

const server = setupServer(http.post("https://api.sarvam.ai/v2/chat/completions", async ({ request }) => {
  expect(request.headers.get("authorization")).toBe("Bearer test-model-key");
  const body = await request.json() as { model: string; max_tokens: number };
  expect(body.max_tokens).toBe(32);
  return HttpResponse.json({
    id: "completion-test",
    model: body.model,
    choices: [{ index: 0, message: { role: "assistant", content: body.model }, finish_reason: "stop" }],
    usage: { prompt_tokens: 5, completion_tokens: 3, total_tokens: 8 },
  });
}));

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterAll(() => server.close());

it("sends the configured model for each task to Sarvam's chat endpoint", async () => {
  const models = createSarvamModels({
    apiKey: "test-model-key",
    models: { summary: "sarvam-105b", judge: "gemma4" },
  });

  const summary = await generateText({ model: models.modelFor("summary"), prompt: "Summarize.", maxOutputTokens: 32 });
  const judge = await generateText({ model: models.modelFor("judge"), prompt: "Score the reply.", maxOutputTokens: 32 });
  expect(summary.text).toBe("sarvam-105b");
  expect(judge.text).toBe("gemma4");
});
