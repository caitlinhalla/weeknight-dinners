// Signed-in routes. API Gateway has already checked the Cognito token.
import { randomUUID } from "node:crypto";
import { LambdaClient, InvokeCommand } from "@aws-sdk/client-lambda";
import { json, readBody, parseJson, caller } from "./lib/http.mjs";
import { getItem, putItem, startTrial, reserveUsage, secret, userKey } from "./lib/aws.mjs";
import { entitlement, weekKey, describe } from "./lib/entitle.mjs";
import { cleanInput } from "./lib/plan.mjs";
import { stripe } from "./lib/stripe.mjs";

const lambda = new LambdaClient({});
const TRIAL_DAYS = Number(process.env.TRIAL_DAYS || 7);
const LIMIT = Number(process.env.WEEKLY_LIMIT || 10);
const APP_URL = process.env.APP_URL;
const nowSec = () => Math.floor(Date.now() / 1000);

async function status(sub, now) {
  const [billing, usage] = await Promise.all([
    getItem(userKey(sub), "BILLING"),
    getItem(userKey(sub), "USAGE#" + weekKey(now)),
  ]);
  return { billing, used: usage?.count || 0 };
}

const routes = {
  async "GET /me"({ sub, email }) {
    const now = Date.now();
    const { billing, used } = await status(sub, now);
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

  async "POST /plan"({ sub }, event) {
    const input = cleanInput(parseJson(readBody(event, 60_000)));
    const now = Date.now();
    const { billing } = await status(sub, now);
    const ent = entitlement(billing, now, TRIAL_DAYS);
    if (!ent.ok) return json(402, { error: "subscribe", message: "Your free week is over." });

    const week = weekKey(now);
    try {
      await reserveUsage(sub, week, LIMIT, nowSec() + 21 * 86400);
    } catch (e) {
      if (e.name === "ConditionalCheckFailedException")
        return json(429, { error: "weekly_limit", message: `You've used this week's ${LIMIT} plans. It resets on Monday.` });
      throw e;
    }
    if (ent.startsNow) await startTrial(sub, now);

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

  async "POST /billing/checkout"({ sub, email }) {
    const billing = await getItem(userKey(sub), "BILLING");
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
};

export async function handler(event) {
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
