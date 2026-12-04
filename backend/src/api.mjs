// Signed-in routes. API Gateway has already checked the Cognito token.
import { randomUUID } from "node:crypto";
import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";
import { CognitoIdentityProviderClient, AdminDeleteUserCommand } from "@aws-sdk/client-cognito-identity-provider";
import { json, readBody, parseJson, caller } from "./lib/http.mjs";
import { getItem, putItem, deleteItem, deleteMany, queryAll, setFields, startTrial, reserveUsage, secret, userKey } from "./lib/aws.mjs";
import { cleanPrefs, slotsFor, verifyToken } from "./lib/remind.mjs";
import { shoppingListBody, createShoppingList } from "./lib/instacart.mjs";
import { entitlement, weekKey, describe, trialMarkerKey } from "./lib/entitle.mjs";
import { cleanInput } from "./lib/plan.mjs";
import { stripe, cancelAllSubscriptions } from "./lib/stripe.mjs";

const lambda = new LambdaClient({});
const cognito = new CognitoIdentityProviderClient({});
const TRIAL_DAYS = Number(process.env.TRIAL_DAYS || 14);
const LIMIT = Number(process.env.WEEKLY_LIMIT || 10);
const APP_URL = process.env.APP_URL;
const nowSec = () => Math.floor(Date.now() / 1000);

const TRIAL_MARKER_DAYS = 365;
const trialKey = async (email) => trialMarkerKey(email, await secret("unsubscribe-secret"));

async function status(sub, now, email) {
  let [billing, usage] = await Promise.all([
    getItem(userKey(sub), "BILLING"),
    getItem(userKey(sub), "USAGE#" + weekKey(now)),
  ]);
  // A new account whose email already had a trial (on an account since deleted) carries on from
  // that trial's start, so deleting and signing up again doesn't restart the free days.
  if (!billing?.trialStartedAt && email) {
    const prior = await getItem(await trialKey(email), "EMAIL");
    if (prior?.trialStartedAt) {
      await startTrial(sub, prior.trialStartedAt);
      billing = { ...billing, trialStartedAt: prior.trialStartedAt };
    }
  }
  return { billing, used: usage?.count || 0 };
}

const routes = {
  async "GET /me"({ sub, email }) {
    const now = Date.now();
    const { billing, used } = await status(sub, now, email);
    return json(200, { email, ...describe(billing, now, TRIAL_DAYS, used, LIMIT) });
  },

  async "GET /state"({ sub }) {
    const item = await getItem(userKey(sub), "STATE");
    return json(200, { state: item ? JSON.parse(item.json) : null, at: item?.at || 0 });
  },

  async "PUT /state"({ sub }, event) {
    const raw = readBody(event, 350_000);
    const body = parseJson(raw);
    if (!body.state || typeof body.state !== "object") return json(400, { error: "state required" });
    const at = Date.now();
    await putItem({ pk: userKey(sub), sk: "STATE", json: JSON.stringify(body.state), at });
    return json(200, { at });
  },

  async "POST /plan"({ sub, email }, event) {
    const input = cleanInput(parseJson(readBody(event, 60_000)));
    const now = Date.now();
    const { billing } = await status(sub, now, email);
    const ent = entitlement(billing, now, TRIAL_DAYS);
    if (!ent.ok) return json(402, { error: "subscribe", message: "Your free trial has ended." });

    const week = weekKey(now);
    try {
      await reserveUsage(sub, week, LIMIT, nowSec() + 21 * 86400);
    } catch (e) {
      if (e.name === "ConditionalCheckFailedException")
        return json(429, { error: "weekly_limit", message: `You've used this week's ${LIMIT} plans. It resets on Monday.` });
      throw e;
    }
    if (ent.startsNow) await startTrial(sub, now);
    await setFields(userKey(sub), "BILLING", { lastPlanAt: now });

    const jobId = randomUUID();
    await putItem({ pk: userKey(sub), sk: "JOB#" + jobId, status: "pending", createdAt: now, ttl: nowSec() + 86400 });
    await lambda.send(new InvokeCommand({
      FunctionName: process.env.WORKER_NAME,
      InvocationType: "Event",
      Payload: Buffer.from(JSON.stringify({ sub, jobId, week, input })),
    }));
    return json(202, { jobId });
  },

  async "GET /jobs/{id}"({ sub }, event) {
    const id = String(event.pathParameters?.id || "").replace(/[^a-f0-9-]/gi, "");
    const job = await getItem(userKey(sub), "JOB#" + id);
    if (!job) return json(404, { error: "not_found" });
    return json(200, { status: job.status, recipes: job.recipes || null, error: job.error || null });
  },

  async "GET /reminders"({ sub }) {
    const r = await getItem(userKey(sub), "REMIND");
    return json(200, r ? { weekly: r.weekly, weeklyDay: r.weeklyDay, weeklyHour: r.weeklyHour, nightly: r.nightly, nightlyHour: r.nightlyHour, tz: r.tz, set: true } : { set: false });
  },

  async "PUT /reminders"({ sub, email }, event) {
    const prev = (await getItem(userKey(sub), "REMIND")) || {};
    const prefs = cleanPrefs(parseJson(readBody(event, 2000)), prev);
    const now = Date.now();
    const slots = slotsFor(prefs, now);
    // Move the person between the hourly slots the sender reads.
    if (prev.weeklySlot != null && prev.weeklySlot !== slots.weekly) await deleteItem("SLOT#W#" + prev.weeklySlot, sub);
    if (prev.nightlySlot != null && prev.nightlySlot !== slots.nightly) await deleteItem("SLOT#N#" + prev.nightlySlot, sub);
    if (slots.weekly != null) await putItem({ pk: "SLOT#W#" + slots.weekly, sk: sub });
    if (slots.nightly != null) await putItem({ pk: "SLOT#N#" + slots.nightly, sk: sub });
    await putItem({
      ...prev, pk: userKey(sub), sk: "REMIND", ...prefs, email,
      weeklySlot: slots.weekly, nightlySlot: slots.nightly,
      consentAt: prefs.weekly || prefs.nightly ? prev.consentAt || now : prev.consentAt,
      updatedAt: now,
    });
    return json(200, { ok: true });
  },

  async "POST /groceries/instacart"(_who, event) {
    const key = await secret("instacart-key").catch(() => null);
    if (!key) return json(501, { error: "instacart_off", message: "Instacart ordering isn't set up yet." });
    const body = parseJson(readBody(event, 60_000));
    const req = shoppingListBody(body.items, { linkback: APP_URL });
    if (!req.line_items.length) return json(400, { error: "empty", message: "Nothing to buy yet." });
    const url = await createShoppingList(key, process.env.INSTACART_BASE_URL, req);
    return json(200, { url });
  },

  async "POST /billing/checkout"({ sub, email }) {
    const billing = await getItem(userKey(sub), "BILLING");
    // Already subscribed (a second tap, another device): open billing instead of starting a second subscription.
    if (billing?.customerId && entitlement(billing, Date.now(), TRIAL_DAYS).kind === "subscribed") {
      const portal = await stripe(await secret("stripe-secret"), "billing_portal/sessions", { customer: billing.customerId, return_url: APP_URL });
      return json(200, { url: portal.url });
    }
    const session = await stripe(await secret("stripe-secret"), "checkout/sessions", {
      mode: "subscription",
      line_items: [{ price: process.env.STRIPE_PRICE_ID, quantity: 1 }],
      client_reference_id: sub,
      ...(billing?.customerId ? { customer: billing.customerId } : { customer_email: email }),
      subscription_data: { metadata: { userSub: sub } },
      allow_promotion_codes: true,
      success_url: APP_URL + "?billing=success",
      cancel_url: APP_URL + "?billing=cancel",
    });
    return json(200, { url: session.url });
  },

  async "POST /billing/portal"({ sub }) {
    const billing = await getItem(userKey(sub), "BILLING");
    if (!billing?.customerId) return json(400, { error: "no_customer" });
    const session = await stripe(await secret("stripe-secret"), "billing_portal/sessions", {
      customer: billing.customerId,
      return_url: APP_URL,
    });
    return json(200, { url: session.url });
  },

  /**
   * Delete my account: stop billing, erase everything stored about the person, remove the sign-in.
   * Order matters. Stripe goes first, so a failure there leaves the account untouched and the person
   * can try again; the sign-in goes last, so a retry can still authenticate if a step in between fails.
   * Stripe's own records (the customer and past invoices) stay with Stripe for tax and refunds.
   */
  async "DELETE /account"({ sub, email }) {
    const key = userKey(sub);
    const [billing, remind] = await Promise.all([getItem(key, "BILLING"), getItem(key, "REMIND")]);
    // Every subscription, not just the one we know of, so a stray duplicate can't keep charging.
    if (billing?.customerId) await cancelAllSubscriptions(await secret("stripe-secret"), billing.customerId);
    // Remember that this email used its trial (a keyed hash of it, no other data), so a new account
    // with the same email can't start a fresh one. Someone who subscribed without a trial start counts as used.
    const used = billing?.trialStartedAt || (billing?.customerId ? 1 : 0);
    if (used && email) {
      await putItem({ pk: await trialKey(email), sk: "EMAIL", trialStartedAt: used, ttl: nowSec() + TRIAL_MARKER_DAYS * 86400 });
    }
    // Stripe still sends events for the canceled subscription; this marker tells the webhook to ignore them.
    await putItem({ pk: "DELETED#" + sub, sk: "USER", deletedAt: Date.now(), ttl: nowSec() + 90 * 86400 });
    const items = await queryAll(key);
    await deleteMany([
      ...items.map((i) => ({ pk: i.pk, sk: i.sk })),
      ...(remind?.weeklySlot != null ? [{ pk: "SLOT#W#" + remind.weeklySlot, sk: sub }] : []),
      ...(remind?.nightlySlot != null ? [{ pk: "SLOT#N#" + remind.nightlySlot, sk: sub }] : []),
      ...(billing?.customerId ? [{ pk: "CUSTOMER#" + billing.customerId, sk: "USER" }] : []),
    ]);
    // With email sign-in, Cognito's username is the person's sub.
    await cognito.send(new AdminDeleteUserCommand({ UserPoolId: process.env.USER_POOL_ID, Username: sub }))
      .catch((e) => { if (e.name !== "UserNotFoundException") throw e; });
    console.log("account deleted", sub);
    return json(200, { deleted: true });
  },
};

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const page = (statusCode, inner) => ({
  statusCode,
  headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  body: `<!doctype html><meta name=viewport content="width=device-width"><title>Reminders</title><body style="font-family:Georgia,serif;background:#f7f4ef;color:#1d1b18;padding:48px 24px;max-width:520px;margin:auto"><h1 style="font-weight:400">Reminders</h1>${inner}<p><a href="${esc(APP_URL)}" style="color:#1d1b18">Back to Weeknight Dinners</a></p>`,
});
const para = (msg) => `<p style="font-family:Helvetica,Arial,sans-serif;font-size:16px">${msg}</p>`;

/**
 * The link at the bottom of reminder emails. No sign-in needed.
 * GET only shows a confirm button: email security scanners open links in mail, and a GET that
 * unsubscribed would turn reminders off without the person asking. The button (and mail apps'
 * one-click unsubscribe, RFC 8058) POST to the same URL, which is what actually turns them off.
 */
async function unsubscribe(event) {
  const q = event.queryStringParameters || {};
  const ok = !!(q.u && q.t) && verifyToken(q.u, q.t, await secret("unsubscribe-secret"));
  if (!ok) return page(400, para("That link didn't work. You can turn reminders off in the app."));
  if (event.requestContext?.http?.method !== "POST") {
    return page(200, para("Turn off all Weeknight Dinners reminder emails?") +
      `<form method="post"><button style="font:16px Helvetica,Arial,sans-serif;background:#1d1b18;color:#fff;border:0;border-radius:999px;padding:14px 24px;cursor:pointer">Turn off reminders</button></form>`);
  }
  if (await getItem(userKey(q.u), "REMIND")) {
    await setFields(userKey(q.u), "REMIND", { weekly: false, nightly: false, unsubscribedAt: Date.now() });
  }
  return page(200, para("You won't get any more reminder emails. You can turn them back on in the app."));
}

export async function handler(event) {
  if (event.routeKey === "GET /unsubscribe" || event.routeKey === "POST /unsubscribe") return unsubscribe(event);
  const who = caller(event);
  if (!who.sub) return json(401, { error: "sign_in" });
  const route = routes[event.routeKey];
  if (!route) return json(404, { error: "not_found" });
  try {
    return await route(who, event);
  } catch (e) {
    if (e.status) return json(e.status, { error: e.message });
    console.error(event.routeKey, e);
    return json(500, { error: "server_error" });
  }
}
