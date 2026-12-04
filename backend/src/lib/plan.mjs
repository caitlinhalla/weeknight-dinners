// Pure helpers for planning: input cleaning, the prompt, the output schema, result cleaning.

export const SERVING_RULES = {
  "Plain kids' plates set aside":
    "Include a step where plain components (plain protein, plain veg, plain starch) are set aside for the kids BEFORE sauces, onion or strong spices go in. Keep the shared base mild (salt, a little garlic at most); ginger, chili, lots of garlic and hot sauce go only into an adults-only sauce or a final step.",
  "Sauce on the side": "Keep sauces and dressings separate so each person adds their own.",
  "Build-your-own (bowls, tacos)": "Prefer meals served as separate components people assemble themselves.",
  "Keep it all mild": "Keep every part mild; offer heat only as a condiment.",
  "Toddler-safe cuts": "Say how to cut or soften food for a toddler (no whole grapes, cherry tomatoes or round slices).",
};

const str = (v, max = 200) => String(v ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const list = (v, maxItems, maxLen = 120) =>
  (Array.isArray(v) ? v : []).map((x) => str(x, maxLen)).filter(Boolean).slice(0, maxItems);

/** Normalise what the page sends; anything odd is trimmed rather than rejected. */
export function cleanInput(body) {
  const p = body?.profile ?? {};
  const count = Math.min(7, Math.max(1, Math.round(Number(body?.count) || 4)));
  return {
    count,
    profile: {
      adults: Math.min(12, Math.max(0, Math.round(Number(p.adults) || 0))),
      kids: str(p.kids, 60),
      avoid: list(p.avoid, 20, 40),
      avoidOther: str(p.avoidOther, 300),
      lean: list(p.lean, 10, 40),
      equip: list(p.equip, 12, 40),
      handsOn: Math.min(120, Math.max(10, Number(p.handsOn) || 30)),
      serve: list(p.serve, 8, 60),
      inspiration: list(p.inspiration, 12, 60),
      loves: str(p.loves, 300),
    },
    pantry: list(body?.pantry, 150, 100),
    extra: str(body?.extra, 300),
    avoidTitles: list(body?.avoidTitles, 40, 100),
  };
}

export const SYSTEM = `You plan family weeknight dinners. You write practical, tested-feeling home recipes for a busy parent who often cooks alone while watching a child.
Rules you always follow:
- Never include anything on the family's must-avoid list, and watch for hidden sources (soy sauce, flour-thickened sauces, stock, breadcrumbs, marinades, spice blends).
- Use what the family already has first. Mark an ingredient "need": true only when it is not in their list; keep these few.
- Write every amount inside the steps so the cook never has to flip back to the ingredient list.
- Give prep-ahead notes: what can be chopped, marinated or made ahead, and how far ahead.
- Favour hands-off methods (oven, pressure cooker, simmering) and the family's own kitchen gear.
- If a packaged item could hide something on the must-avoid list, say which label to check in "check"; otherwise "check" is an empty string.
- When the family names recipe creators they love, cook in their spirit (their flavour profiles, techniques and kinds of dishes) but write your own original recipes; never reproduce or name one of their recipes.
- For each ingredient give "item" as the cook reads it ("1½ lb boneless chicken thighs"), "name" as a plain grocery search term ("chicken thighs"), and "quantity" and "unit" for shopping (unit one of: each, lb, oz, g, kg, cup, tbsp, tsp, ml, l, can, package, bunch, head, clove).
- Each dinner in a plan is different from the others and from any listed past dinners.`;

export function buildPrompt(input) {
  const { count, profile: p, pantry, extra, avoidTitles } = input;
  const avoid = [...p.avoid, ...(p.avoidOther ? [p.avoidOther] : [])];
  const serving = p.serve.length
    ? "Serving needs: " + p.serve.map((x) => SERVING_RULES[x] || x).join(" ") +
      ' Put the serving guidance in one or two sentences in "serving".'
    : 'Everyone eats the same meal; leave "serving" empty unless there is a genuinely useful tip.';
  return [
    `Plan exactly ${count} different dinner${count > 1 ? "s" : ""} for this family.`,
    "",
    "FAMILY",
    `- Adults: ${p.adults}`,
    `- Kids' ages: ${p.kids || "none given"}`,
    `- MUST AVOID (strict): ${avoid.join(", ") || "nothing"}`,
    `- Eating style: ${p.lean.join(", ") || "no preference"}`,
    `- Kitchen gear: ${p.equip.join(", ") || "basic stovetop and oven"}`,
    `- Max hands-on time per dinner: ${p.handsOn} minutes`,
    `- Recipe creators they love: ${p.inspiration.join(", ") || "not given"}`,
    `- Other dishes and styles they love: ${p.loves || "not given"}`,
    "",
    "WHAT THEY ALREADY HAVE",
    pantry.length ? pantry.map((x) => "- " + x).join("\n") : "Not given; use common pantry staples.",
    "",
    "THIS WEEK",
    extra || "Nothing special.",
    "",
    "SERVING",
    serving,
    "",
    "DO NOT REPEAT",
    avoidTitles.join("; ") || "none",
  ].join("\n");
}

const recipeSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title", "serves", "totalMin", "handsOnMin", "serving", "check", "prepAhead", "ingredients", "steps"],
  properties: {
    title: { type: "string" },
    serves: { type: "string" },
    totalMin: { type: "integer" },
    handsOnMin: { type: "integer" },
    serving: { type: "string" },
    check: { type: "string" },
    prepAhead: { type: "array", items: { type: "string" } },
    ingredients: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["item", "name", "quantity", "unit", "need"],
        properties: {
          item: { type: "string" },
          name: { type: "string" },
          quantity: { type: "number" },
          unit: { type: "string" },
          need: { type: "boolean" },
        },
      },
    },
    steps: { type: "array", items: { type: "string" } },
  },
};

export const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["recipes"],
  properties: { recipes: { type: "array", items: recipeSchema } },
};

/** Keep only well-formed recipes, cap sizes, and cut to the requested count. */
export function cleanRecipes(out, count) {
  const rs = Array.isArray(out?.recipes) ? out.recipes : [];
  return rs
    .filter((r) => r && typeof r.title === "string" && r.title.trim())
    .slice(0, count)
    .map((r) => ({
      title: str(r.title, 120),
      serves: str(r.serves, 80),
      totalMin: Math.max(0, Math.round(Number(r.totalMin) || 0)),
      handsOnMin: Math.max(0, Math.round(Number(r.handsOnMin) || 0)),
      serving: str(r.serving, 600),
      check: str(r.check, 300),
      prepAhead: list(r.prepAhead, 10, 400),
      ingredients: (Array.isArray(r.ingredients) ? r.ingredients : [])
        .slice(0, 40)
        .map((g) => (typeof g === "string" ? { item: str(g), need: false } : {
          item: str(g?.item),
          name: str(g?.name, 80) || undefined,
          quantity: Number(g?.quantity) > 0 ? Number(g.quantity) : undefined,
          unit: str(g?.unit, 20) || undefined,
          need: !!g?.need,
        }))
        .filter((g) => g.item),
      steps: list(r.steps, 20, 800),
    }));
}
