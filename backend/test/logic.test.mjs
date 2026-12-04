import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { cleanInput, buildPrompt, cleanRecipes, OUTPUT_SCHEMA } from "../src/lib/plan.mjs";
import { entitlement, weekKey, describe, normalizeEmail, trialMarkerKey } from "../src/lib/entitle.mjs";
import { formEncode, verifySignature, subscriptionFields, cancelAllSubscriptions, STRIPE_VERSION } from "../src/lib/stripe.mjs";
import { localParts, offsetMinutes, slotsFor, utcSlots, due, cleanPrefs, signToken, verifyToken } from "../src/lib/remind.mjs";
import { shoppingListBody } from "../src/lib/instacart.mjs";
import { readBody } from "../src/lib/http.mjs";
import { askClaude } from "../src/lib/claude.mjs";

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
  assert.deepEqual(rs[0].ingredients.map((g) => [g.item, g.need]), [["salt", false], ["beef", true]]);
  assert.equal(rs[1].title, "B");
  assert.deepEqual(cleanRecipes(null, 4), []);
});

test("free trial starts at first plan, lasts 14 days, then needs a subscription", () => {
  const now = Date.UTC(2026, 11, 4);
  assert.deepEqual(entitlement(null, now, 14).startsNow, true);
  assert.equal(entitlement({ trialStartedAt: now - 13 * DAY }, now, 14).ok, true);
  const exp = entitlement({ trialStartedAt: now - 15 * DAY }, now, 14);
  assert.equal(exp.ok, false);
  assert.equal(exp.kind, "expired");
  assert.equal(entitlement({ trialStartedAt: now - 30 * DAY, subStatus: "active" }, now, 14).kind, "subscribed");
  assert.equal(entitlement({ trialStartedAt: now - 30 * DAY, subStatus: "canceled" }, now, 14).ok, false);
});

test("describe reports usage and plan", () => {
  const d = describe({ subStatus: "active", customerId: "cus_1" }, Date.now(), 14, 3, 10);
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

test("prompt includes favourite creators and asks for original recipes", () => {
  const i = cleanInput({ profile: { inspiration: ["Mary's Whole Life", "Nom Nom Paleo"] } });
  assert.match(buildPrompt(i), /Recipe creators they love: Mary's Whole Life, Nom Nom Paleo/);
});

test("cleanRecipes keeps shoppable name, quantity and unit", () => {
  const [r] = cleanRecipes({ recipes: [{ title: "A", ingredients: [{ item: "1½ lb chicken thighs", name: "chicken thighs", quantity: 1.5, unit: "lb", need: true }] }] }, 1);
  assert.deepEqual(r.ingredients[0], { item: "1½ lb chicken thighs", name: "chicken thighs", quantity: 1.5, unit: "lb", need: true });
});

test("time zones: Toronto offset and local parts", () => {
  const winter = Date.UTC(2026, 11, 4, 21, 0); // Fri 4 Dec, 16:00 in Toronto
  assert.equal(offsetMinutes("America/Toronto", winter), -300);
  assert.equal(offsetMinutes("America/Toronto", Date.UTC(2026, 6, 1, 12)), -240);
  assert.equal(offsetMinutes("America/St_Johns", winter), -210);
  assert.deepEqual(localParts("America/Toronto", winter), { dow: 5, hour: 16, ymd: "2026-12-04" });
});

test("reminder slots land on the right UTC hour, including half-hour zones", () => {
  const now = Date.UTC(2026, 11, 4, 12);
  const p = { tz: "America/Toronto", weekly: true, weeklyDay: 0, weeklyHour: 9, nightly: true, nightlyHour: 16 };
  assert.deepEqual(slotsFor(p, now), { weekly: 14, nightly: 21 }); // Sun 14:00 UTC, 21:00 UTC
  const nl = slotsFor({ ...p, tz: "America/St_Johns" }, now);
  assert.equal(nl.nightly, 20); // 16:00 NST = 19:30 UTC, sent at 20:00 UTC = 16:30 local
  const run = Date.UTC(2026, 11, 4, 21, 2);
  assert.ok(utcSlots(run).nightly.includes(21));
  assert.equal(due("nightly", p, run), true);
  assert.equal(due("nightly", { ...p, nightlySent: "2026-12-04" }, run), false);
  assert.equal(due("nightly", { ...p, nightly: false }, run), false);
  assert.equal(due("weekly", p, Date.UTC(2026, 11, 6, 14, 2)), true); // Sunday 9am Toronto
  assert.equal(due("weekly", p, run), false);
  // Daylight saving: in July 16:00 Toronto is 20:00 UTC, one slot earlier; the sender checks neighbours.
  assert.ok(utcSlots(Date.UTC(2026, 6, 3, 20, 2)).nightly.includes(21));
  assert.equal(due("nightly", p, Date.UTC(2026, 6, 3, 20, 2)), true);
});

test("cleanPrefs validates input", () => {
  const p = cleanPrefs({ weekly: 1, weeklyDay: 9, weeklyHour: "8", nightly: false, tz: "Not/AZone" });
  assert.deepEqual(p, { weekly: true, weeklyDay: 0, weeklyHour: 8, nightly: false, nightlyHour: 16, tz: "America/Toronto" });
});

test("unsubscribe tokens", () => {
  const tok = signToken("user-1", "s3cret");
  assert.equal(verifyToken("user-1", tok, "s3cret"), true);
  assert.equal(verifyToken("user-2", tok, "s3cret"), false);
  assert.equal(verifyToken("user-1", tok + "x", "s3cret"), false);
  assert.equal(verifyToken("user-1", undefined, "s3cret"), false);
});

test("Instacart shopping list body", () => {
  const b = shoppingListBody([
    { name: "chicken thighs", display: "1½ lb chicken thighs", quantity: 1.5, unit: "lb" },
    { name: "Chicken thighs", display: "dupe" },
    { name: "lemon", display: "1 lemon", quantity: 1, unit: "each" },
    { name: "mystery", quantity: 2, unit: "handfuls" },
    { display: "" },
  ], { linkback: "https://example.com/" });
  assert.equal(b.line_items.length, 3);
  assert.deepEqual(b.line_items[0], { name: "chicken thighs", display_text: "1½ lb chicken thighs", line_item_measurements: [{ quantity: 1.5, unit: "lb" }] });
  assert.equal(b.line_items[2].line_item_measurements, undefined);
  assert.equal(b.landing_page_configuration.partner_linkback_url, "https://example.com/");
  assert.equal(b.link_type, "shopping_list");
});

test("readBody limits by bytes, not characters", () => {
  assert.equal(readBody({ body: "abc" }, 3), "abc");
  assert.throws(() => readBody({ body: "ééé" }, 4), { status: 413 }); // 3 characters, 6 bytes
});

test("askClaude sends effort, refusal fallback and schema; maps a timeout", async () => {
  const realFetch = globalThis.fetch;
  try {
    let sent;
    globalThis.fetch = async (url, init) => {
      sent = { headers: init.headers, body: JSON.parse(init.body), signal: init.signal };
      return new Response(JSON.stringify({ stop_reason: "end_turn", content: [{ type: "thinking", thinking: "" }, { type: "text", text: '{"recipes":[]}' }], usage: {} }));
    };
    const r = await askClaude("k", "plan", { model: "claude-sonnet-5-5" });
    assert.deepEqual(r.data, { recipes: [] });
    assert.equal(sent.body.output_config.effort, "medium");
    assert.equal(sent.body.output_config.format.type, "json_schema");
    assert.equal(sent.body.fallbacks, "default");
    assert.equal(sent.body.max_tokens, 16000);
    assert.equal(sent.headers["anthropic-beta"], "server-side-fallback-2026-07-01");
    assert.ok(sent.signal);

    globalThis.fetch = async () => { throw Object.assign(new Error("slow"), { name: "TimeoutError" }); };
    await assert.rejects(askClaude("k", "plan"), { code: "timeout" });
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("cancelAllSubscriptions pins the API version and cancels only subscriptions that can still charge", async () => {
  const realFetch = globalThis.fetch;
  const calls = [];
  try {
    globalThis.fetch = async (url, init) => {
      calls.push({ url, method: init.method, version: init.headers["stripe-version"], body: init.body });
      const data = url.includes("?") ? { data: [{ id: "sub_a", status: "active" }, { id: "sub_b", status: "canceled" }, { id: "sub_c", status: "past_due" }] } : { id: "x", status: "canceled" };
      return new Response(JSON.stringify(data));
    };
    await cancelAllSubscriptions("sk_test", "cus_1");
    assert.equal(calls[0].method, "GET");
    assert.match(calls[0].url, /subscriptions\?customer=cus_1&status=all&limit=100$/);
    assert.equal(calls[0].body, undefined);
    assert.deepEqual(calls.slice(1).map((c) => [c.method, c.url.split("/").pop()]), [["DELETE", "sub_a"], ["DELETE", "sub_c"]]);
    assert.ok(calls.every((c) => c.version === STRIPE_VERSION));
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("normalizeEmail treats aliases of one mailbox as the same email", () => {
  assert.equal(normalizeEmail("  Jane.Doe+dinners@Gmail.com "), "janedoe@gmail.com");
  assert.equal(normalizeEmail("jane.doe@googlemail.com"), "janedoe@gmail.com");
  assert.equal(normalizeEmail("jane.doe+x@example.ca"), "jane.doe@example.ca"); // dots matter outside Gmail
  assert.equal(normalizeEmail(""), "");
});

test("trialMarkerKey is a keyed hash: same mailbox matches, the email itself never appears", () => {
  const a = trialMarkerKey("Jane.Doe+1@gmail.com", "s1");
  assert.equal(a, trialMarkerKey("janedoe@gmail.com", "s1"));
  assert.notEqual(a, trialMarkerKey("janedoe@gmail.com", "s2"));
  assert.notEqual(a, trialMarkerKey("other@gmail.com", "s1"));
  assert.match(a, /^TRIAL#[A-Za-z0-9_-]{43}$/);
  assert.ok(!a.includes("jane"));
});
