// One call to the Claude Messages API with a JSON schema for the answer.
import { SYSTEM, OUTPUT_SCHEMA } from "./plan.mjs";

export async function askClaude(apiKey, prompt, { model = process.env.CLAUDE_MODEL, maxTokens = 32000 } = {}) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2026-10-21",
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: prompt }],
      output_config: { format: { type: "json_schema", schema: OUTPUT_SCHEMA } },
    }),
  });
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
