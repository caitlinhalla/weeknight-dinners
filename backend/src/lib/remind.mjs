// Pure helpers for email reminders: time zones, hourly slots, unsubscribe tokens.
import { createHmac, timingSafeEqual } from "node:crypto";

const DOW = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function validTz(tz) {
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

/** Local weekday (0 = Sunday), hour and date (YYYY-MM-DD) in a time zone. */
export function localParts(tz, ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: tz, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { dow: DOW[p.weekday], hour: Number(p.hour), ymd: `${p.year}-${p.month}-${p.day}` };
}

/** Minutes the zone is ahead of UTC at that moment (Toronto in winter: -300). */
export function offsetMinutes(tz, ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23",
  }).formatToParts(new Date(ms)).map((x) => [x.type, Number(x.value)]));
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  return Math.round((asUtc - Math.floor(ms / 60000) * 60000) / 60000);
}

const mod = (a, n) => ((a % n) + n) % n;

/**
 * The UTC hour slots a person's reminders fall in: weekly as hour-of-week (0..167, Sunday 00:00 UTC = 0),
 * nightly as hour-of-day. The hourly sender also checks neighbouring slots and the person's local
 * time, so daylight-saving changes and half-hour zones still land on the right hour.
 */
export function slotsFor(prefs, ms) {
  const off = offsetMinutes(prefs.tz, ms);
  const weekly = prefs.weekly ? mod(Math.ceil((prefs.weeklyDay * 1440 + prefs.weeklyHour * 60 - off) / 60), 168) : null;
  const nightly = prefs.nightly ? mod(Math.ceil((prefs.nightlyHour * 60 - off) / 60), 24) : null;
  return { weekly, nightly };
}

export function utcSlots(ms) {
  const d = new Date(ms);
  const how = d.getUTCDay() * 24 + d.getUTCHours();
  return {
    weekly: [mod(how - 1, 168), how, mod(how + 1, 168)],
    nightly: [mod(d.getUTCHours() - 1, 24), d.getUTCHours(), mod(d.getUTCHours() + 1, 24)],
  };
}

/** Is it time to send this kind of reminder now, and not already sent today? */
export function due(kind, prefs, ms) {
  const l = localParts(prefs.tz, ms);
  if (kind === "weekly") return !!prefs.weekly && l.dow === prefs.weeklyDay && l.hour === prefs.weeklyHour && prefs.weeklySent !== l.ymd;
  return !!prefs.nightly && l.hour === prefs.nightlyHour && prefs.nightlySent !== l.ymd;
}

export function cleanPrefs(body, prev = {}) {
  const tz = validTz(body?.tz) ? body.tz : prev.tz || "America/Toronto";
  const int = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) && n >= lo && n <= hi ? n : d; };
  return {
    weekly: !!body?.weekly,
    weeklyDay: int(body?.weeklyDay, 0, 6, prev.weeklyDay ?? 0),
    weeklyHour: int(body?.weeklyHour, 0, 23, prev.weeklyHour ?? 9),
    nightly: !!body?.nightly,
    nightlyHour: int(body?.nightlyHour, 0, 23, prev.nightlyHour ?? 16),
    tz,
  };
}

export const signToken = (sub, secret) => createHmac("sha256", secret).update("unsub:" + sub).digest("base64url");
export function verifyToken(sub, token, secret) {
  if (!sub || !token) return false;
  const a = Buffer.from(signToken(sub, secret)), b = Buffer.from(String(token));
  return a.length === b.length && timingSafeEqual(a, b);
}
