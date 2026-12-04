// One call to the Claude Messages API with a JSON schema for the answer.
import { SYSTEM, OUTPUT_SCHEMA } from "./plan.mjs";

/**
 * effort "medium": recipe writing doesn't need deep reasoning, but must-avoid (allergy) checks
 * deserve more than "low". Thinking tokens are billed and slow the plan down, so don't raise it lightly.
 * fallbacks "default": if Claude declines, the API retries on another model inside the same call.
 * timeoutMs stays under the worker's Lambda timeout so a slow call fails in code (and the plan is released).
 */
export async function askClaude(apiKey, prompt, { model = process.env.CLAUDE_MODEL, maxTokens = 16000, effort = "medium", timeoutMs = 240_000 } = {}) {
  let res;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "content-type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2026-10-21",
        "anthropic-beta": "server-side-fallback-2026-07-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: prompt }],
        output_config: { effort, format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
        fallbacks: "default",
      }),
    });
  } catch (e) {
    if (e.name === "TimeoutError") throw Object.assign(new Error("Claude call timed out"), { code: "timeout" });
    throw Object.assign(e, { retryable: true }); // network error
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(`Claude API ${res.status}: ${json?.error?.message || "error"}`);
    err.retryable = res.status === 429 || res.status >= 500;
    throw err;
  }
  if (json.stop_reason === "refusal") throw Object.assign(new Error("refused"), { code: "refused" });
  if (json.stop_reason === "max_tokens") throw Object.assign(new Error("answer cut short"), { code: "too_long" });
  const text = (json.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
  return { data: JSON.parse(text), usage: json.usage };
}
