// Runs one plan in the background: asks Claude, stores the recipes on the job.
import { secret, setFields, releaseUsage, userKey } from "./lib/aws.mjs";
import { buildPrompt, cleanRecipes } from "./lib/plan.mjs";
import { askClaude } from "./lib/claude.mjs";

const MESSAGES = {
  refused: "Claude couldn't plan with those details. Try changing them.",
  too_long: "That plan came out too long. Try fewer dinners.",
  timeout: "That plan took too long. Try again, or plan fewer dinners.",
};

export async function handler({ sub, jobId, week, input }) {
  const key = userKey(sub);
  try {
    const apiKey = await secret("anthropic-key");
    let result;
    try {
      result = await askClaude(apiKey, buildPrompt(input));
    } catch (e) {
      if (!e.retryable) throw e;
      await new Promise((r) => setTimeout(r, 3000));
      result = await askClaude(apiKey, buildPrompt(input));
    }
    const recipes = cleanRecipes(result.data, input.count);
    if (!recipes.length) throw Object.assign(new Error("no recipes"), { code: "empty" });
    await setFields(key, "JOB#" + jobId, { status: "done", recipes, tokensIn: result.usage?.input_tokens, tokensOut: result.usage?.output_tokens });
  } catch (e) {
    console.error("plan failed", jobId, e);
    await releaseUsage(sub, week); // a failed plan doesn't count against the week
    await setFields(key, "JOB#" + jobId, {
      status: "error",
      error: MESSAGES[e.code] || "Something went wrong planning. Please try again.",
    });
  }
}
