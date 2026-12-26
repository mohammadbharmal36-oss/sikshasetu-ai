// ─── OpenRouter client (server-side only) ─────────────────────────────────────
// Calls free models on OpenRouter with an automatic fallback chain: if a model
// is rate-limited (429) or errors, the next free model in the chain is tried.
// The API key lives server-side only — it is never shipped to the browser.

const API_KEY = process.env.OPENROUTER_API_KEY?.trim();
const API_URL = "https://openrouter.ai/api/v1/chat/completions";

// Free models, ordered by preference. All verified available on the free tier.
// (Availability of specific free models shifts over time; the chain tolerates
// any single model being rate-limited or unavailable.)
export const FREE_MODELS = [
  "minimax/minimax-m3:free",
  "nvidia/nemotron-3-super-120b-a12b:free",
  "z-ai/glm-5.2:free",
  "google/gemma-4-26b-a4b-it:free",
  "liquid/lfm-2.5-2.6b:free",
] as const;

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LlmResult {
  text: string;
  model: string;
}

/** Extract the first JSON object from a model reply (handles ```json fences). */
export function extractJson<T>(raw: string): T | null {
  if (!raw) return null;
  let text = raw.trim();
  // strip markdown code fences if present
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();
  // direct parse
  try {
    return JSON.parse(text) as T;
  } catch {
    /* keep trying */
  }
  // first {...} balanced block
  const start = text.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1)) as T;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * Call OpenRouter with the free-model fallback chain.
 * - 429 / 403 / 404 / 5xx errors → try the next model immediately.
 * - A model that is slow counts against the overall deadline.
 * @param overallTimeoutMs budget for the whole chain (default 26s)
 */
export async function callOpenRouter(
  messages: ChatMessage[],
  opts: { maxTokens?: number; temperature?: number; overallTimeoutMs?: number } = {}
): Promise<LlmResult> {
  if (!API_KEY) throw new Error("OPENROUTER_API_KEY is not configured");
  const { maxTokens = 500, temperature = 0.7, overallTimeoutMs = 26000 } = opts;
  const deadline = Date.now() + overallTimeoutMs;

  let lastError = "";
  for (const model of FREE_MODELS) {
    const remaining = deadline - Date.now();
    if (remaining <= 1500) break; // not enough budget left to try another model

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(remaining, 12000));
    try {
      const res = await fetch(API_URL, {
        method: "POST",
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          "Content-Type": "application/json",
          // identify the app to OpenRouter (their convention)
          "HTTP-Referer": "https://sikshasetu-ai.netlify.app",
          "X-Title": "Sikshasetu AI",
        },
        body: JSON.stringify({
          model,
          messages,
          temperature,
          max_tokens: maxTokens,
        }),
      });

      if (!res.ok) {
        // rate-limit / model unavailable / upstream error → next model in chain
        lastError = `${model}: HTTP ${res.status}`;
        continue;
      }

      const data = (await res.json()) as any;
      const text: string | undefined =
        data?.choices?.[0]?.message?.content ?? undefined;
      if (text && text.trim().length > 0) {
        return { text: text.trim(), model };
      }
      lastError = `${model}: empty completion`;
    } catch (e: any) {
      lastError = `${model}: ${e?.name === "AbortError" ? "timeout" : (e?.message ?? "network error")}`;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(`openrouter failed — ${lastError}`);
}
