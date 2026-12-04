// Pure rules for who may plan: free trial, subscription, weekly fair-use cap.
import { createHmac } from "node:crypto";

const DAY = 864e5;
const ACTIVE = new Set(["active", "trialing", "past_due"]);

/** billing: {subStatus?, trialStartedAt?} as stored. now: ms. */
export function entitlement(billing, now, trialDays) {
  if (ACTIVE.has(billing?.subStatus)) return { ok: true, kind: "subscribed" };
  const start = Number(billing?.trialStartedAt) || 0;
  if (!start) return { ok: true, kind: "trial", startsNow: true, trialEndsAt: now + trialDays * DAY };
  const ends = start + trialDays * DAY;
  if (now < ends) return { ok: true, kind: "trial", trialEndsAt: ends };
  return { ok: false, kind: "expired", trialEndsAt: ends };
}

/** ISO-8601 week key, e.g. "2026-W49", in UTC. */
export function weekKey(ms) {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  const thu = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3));
  const yearStart = Date.UTC(thu.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((thu - yearStart) / DAY + 1) / 7);
  return `${thu.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

/** Status shown to the page. */
export function describe(billing, now, trialDays, used, limit) {
  const e = entitlement(billing, now, trialDays);
  return {
    plan: e.kind, // subscribed | trial | expired
    trialStarted: !!billing?.trialStartedAt,
    trialEndsAt: e.kind === "subscribed" ? null : e.trialEndsAt,
    periodEnd: billing?.periodEnd || null,
    cancelAtPeriodEnd: !!billing?.cancelAtPeriodEnd,
    hasCustomer: !!billing?.customerId,
    used,
    limit,
  };
}

/**
 * One mailbox, one spelling: lower case, "+tag" dropped, and for Gmail the dots too
 * (Gmail delivers jane.doe+x@gmail.com to janedoe@gmail.com). Used only to recognise
 * a returning email, never to send to.
 */
export function normalizeEmail(email) {
  const e = String(email || "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1) return e;
  let local = e.slice(0, at).split("+")[0];
  let domain = e.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return local + "@" + domain;
}

/**
 * Table key for "this email already had a free trial", kept after an account is deleted.
 * A keyed hash (HMAC), not the email and not a plain hash: emails are easy to guess,
 * so a plain SHA-256 could be reversed by hashing a list of addresses. Without the secret it can't.
 */
export const trialMarkerKey = (email, secret) =>
  "TRIAL#" + createHmac("sha256", secret).update("trial:" + normalizeEmail(email)).digest("base64url");
