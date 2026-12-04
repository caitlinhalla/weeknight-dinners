import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { cleanInput, buildPrompt, cleanRecipes, OUTPUT_SCHEMA } from "../src/lib/plan.mjs";
import { entitlement, weekKey, describe } from "../src/lib/entitle.mjs";
import { formEncode, verifySignature, subscriptionFields } from "../src/lib/stripe.mjs";

const DAY = 864e5;

test("cleanInput clamps the dinner count and trims lists", () => {
  const i = cleanInput({ count: 99, pantry: ["  rice ", "", "x".repeat(500)], profile: { avoid: ["Gluten"], serve: [] } });
  assert.equal(i.count, 7);
  assert.equal(cleanInput({ count: -3 }).count, 1);
  assert.equal(cleanInput({}).count, 4);
  assert.deepEqual(i.pantry[0], "rice");
  assert.equal(i.pantry.length, 2);
  assert.equal(i.pantry[1].length, 100);
});

test("prompt carries must-avoids, pantry, count and serving rules", () => {
  const p = buildPrompt(cleanInput({
    count: 3,
    pantry: ["ground beef", "rice"],
    profile: { adults: 2, kids: "5, 3", avoid: ["Gluten"], avoidOther: "cilantro", serve: ["Plain kids' plates set aside"] },
    avoidTitles: ["Butter chicken"],
  }));
  assert.match(p, /exactly 3 different dinners/);
  assert.match(p, /MUST AVOID \(strict\): Gluten, cilantro/);
  assert.match(p, /- ground beef/);
  assert.match(p, /set aside for the kids BEFORE/);
  assert.match(p, /Butter chicken/);
});

test("prompt without serving options says everyone eats the same", () => {
  const p = buildPrompt(cleanInput({ profile: { serve: [] } }));
  assert.match(p, /Everyone eats the same meal/);
});

test("output schema follows structured-output rules", () => {
  const walk = (s) => {
    if (s.type === "object") {
      assert.equal(s.additionalProperties, false);
      assert.deepEqual([...s.required].sort(), Object.keys(s.properties).sort());
      Object.values(s.properties).forEach(walk);
    }
    if (s.type === "array") walk(s.items);
  };
  walk(OUTPUT_SCHEMA);
});

test("cleanRecipes drops bad entries and caps to the count", () => {
  const out = { recipes: [
    { title: "A", totalMin: "30", ingredients: ["salt", { item: "beef", need: 1 }], steps: ["Cook"] },
    { title: "" },
    { title: "B" },
    { title: "C" },
  ] };
  const rs = cleanRecipes(out, 2);
  assert.equal(rs.length, 2);
  assert.equal(rs[0].totalMin, 30);
  assert.deepEqual(rs[0].ingredients, [{ item: "salt", need: false }, { item: "beef", need: true }]);
  assert.equal(rs[1].title, "B");
  assert.deepEqual(cleanRecipes(null, 4), []);
});

test("free week starts at first plan, lasts 7 days, then needs a subscription", () => {
  const now = Date.UTC(2026, 11, 4);
  assert.deepEqual(entitlement(null, now, 7).startsNow, true);
  assert.equal(entitlement({ trialStartedAt: now - 3 * DAY }, now, 7).ok, true);
  const exp = entitlement({ trialStartedAt: now - 8 * DAY }, now, 7);
  assert.equal(exp.ok, false);
  assert.equal(exp.kind, "expired");
  assert.equal(entitlement({ trialStartedAt: now - 30 * DAY, subStatus: "active" }, now, 7).kind, "subscribed");
  assert.equal(entitlement({ trialStartedAt: now - 30 * DAY, subStatus: "canceled" }, now, 7).ok, false);
});

test("describe reports usage and plan", () => {
  const d = describe({ subStatus: "active", customerId: "cus_1" }, Date.now(), 7, 3, 10);
  assert.equal(d.plan, "subscribed");
  assert.equal(d.hasCustomer, true);
  assert.equal(d.used, 3);
});

test("weekKey uses ISO weeks", () => {
  assert.equal(weekKey(Date.UTC(2026, 11, 4)), "2026-W49");
  assert.equal(weekKey(Date.UTC(2026, 0, 1)), "2026-W01");
  assert.equal(weekKey(Date.UTC(2027, 0, 3)), "2026-W53");
  assert.equal(weekKey(Date.UTC(2024, 11, 30)), "2025-W01");
});

test("formEncode flattens nested params the way Stripe expects", () => {
  const f = formEncode({ mode: "subscription", line_items: [{ price: "price_1", quantity: 1 }], subscription_data: { metadata: { userSub: "u1" } }, skip: undefined });
  assert.equal(f.toString(), "mode=subscription&line_items%5B0%5D%5Bprice%5D=price_1&line_items%5B0%5D%5Bquantity%5D=1&subscription_data%5Bmetadata%5D%5BuserSub%5D=u1");
});

test("webhook signatures: valid, tampered, stale", () => {
  const secret = "whsec_test", body = '{"id":"evt_1"}', t = 1_700_000_000;
  const sig = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  const header = `t=${t},v1=${sig}`;
  assert.equal(verifySignature(body, header, secret, t + 10), true);
  assert.equal(verifySignature(body + " ", header, secret, t + 10), false);
  assert.equal(verifySignature(body, header, "whsec_other", t + 10), false);
  assert.equal(verifySignature(body, header, secret, t + 1000), false);
  assert.equal(verifySignature(body, undefined, secret, t), false);
});

test("subscriptionFields reads period end from either API version", () => {
  assert.equal(subscriptionFields({ id: "s", status: "active", customer: "c", current_period_end: 100 }).periodEnd, 100000);
  const f = subscriptionFields({ id: "s", status: "active", customer: { id: "c" }, items: { data: [{ current_period_end: 200 }] } });
  assert.equal(f.periodEnd, 200000);
  assert.equal(f.customerId, "c");
});
