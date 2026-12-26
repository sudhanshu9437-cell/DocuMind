import { createGeminiProvider } from "./gemini.ts";
import { createLocalProvider } from "./local.ts";
import type { AiProvider } from "./provider.ts";

export * from "./provider.ts";
export { explainDocument } from "./explain.ts";
export { answerQuestion, NOT_FOUND, type VerifiedAnswer } from "./qa.ts";
export { keywords } from "./local.ts";
export { normalize } from "./understand.ts";
export { createLocalProvider };

export function createAiProvider(env: {
  AI_PROVIDER: "gemini" | "local";
  AI_API_KEY: string;
  AI_MODEL: string;
  AI_FAST_MODEL: string;
  AI_EMBEDDING_MODEL: string;
}): AiProvider {
  return env.AI_PROVIDER === "gemini"
    ? createGeminiProvider({
        apiKey: env.AI_API_KEY,
        model: env.AI_MODEL,
        fastModel: env.AI_FAST_MODEL,
        embeddingModel: env.AI_EMBEDDING_MODEL,
      })
    : createLocalProvider();
}
