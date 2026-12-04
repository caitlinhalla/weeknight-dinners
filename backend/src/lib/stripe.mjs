// Minimal Stripe client (no SDK): form-encoded requests and webhook signature checks.
import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Pinned so request and response shapes don't change when the account's default version moves.
 * Create the webhook endpoint with this same version (docs/SETUP.md, step 5), and change both together.
 */
export const STRIPE_VERSION = "2026-11-18.endive";

/** Flatten {a:{b:1}, c:[x]} into Stripe's form keys a[b]=1, c[0]=x. */
export function formEncode(obj, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") formEncode(v, key, out);
    else out.append(key, String(v));
  }
  return out;
}

export async function stripe(secret, path, params, method = "POST") {
  const query = method === "GET" && params ? "?" + formEncode(params) : "";
  const res = await fetch("https://api.stripe.com/v1/" + path + query, {
    method,
    headers: { authorization: "Bearer " + secret, "content-type": "application/x-www-form-urlencoded", "stripe-version": STRIPE_VERSION },
    body: method !== "GET" && params ? formEncode(params) : undefined,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`Stripe ${path} ${res.status}: ${json?.error?.message || "error"}`);
  return json;
}

/** Verify a Stripe-Signature header. Returns true only for a fresh, matching v1 signature. */
export function verifySignature(rawBody, header, secret, nowSec = Math.floor(Date.now() / 1000), tolerance = 300) {
  if (!header || !secret) return false;
  const parts = header.split(",").map((s) => s.split("="));
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || !sigs.length || Math.abs(nowSec - t) > tolerance) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest();
  return sigs.some((s) => {
    const got = Buffer.from(s, "hex");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

/** Statuses where Stripe will still charge, or try to. */
export const LIVE_STATUSES = new Set(["active", "trialing", "past_due", "unpaid", "incomplete", "paused"]);

/** Cancel, immediately, every subscription of this customer that could still charge. */
export async function cancelAllSubscriptions(secret, customerId) {
  const list = await stripe(secret, "subscriptions", { customer: customerId, status: "all", limit: 100 }, "GET");
  for (const s of list.data || []) {
    if (LIVE_STATUSES.has(s.status)) await stripe(secret, "subscriptions/" + encodeURIComponent(s.id), null, "DELETE");
  }
}

/** Pull what we store from a subscription object, across Stripe API versions. */
export function subscriptionFields(sub) {
  const periodEnd = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end ?? null;
  return {
    subStatus: sub.status,
    subscriptionId: sub.id,
    customerId: typeof sub.customer === "string" ? sub.customer : sub.customer?.id,
    periodEnd: periodEnd ? periodEnd * 1000 : null,
    cancelAtPeriodEnd: !!sub.cancel_at_period_end,
  };
}
