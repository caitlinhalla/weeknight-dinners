// Pure rules for who may plan: free trial, subscription, weekly fair-use cap.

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
