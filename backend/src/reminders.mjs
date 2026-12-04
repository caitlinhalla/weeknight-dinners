// Hourly: send weekly "plan your week" and nightly "tonight's dinner" emails.
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { getItem, queryAll, setFields, secret, userKey } from "./lib/aws.mjs";
import { utcSlots, due, localParts, signToken } from "./lib/remind.mjs";
import { entitlement } from "./lib/entitle.mjs";

const ses = new SESv2Client({});
const APP_URL = process.env.APP_URL;
const API_URL = process.env.API_URL;
const TRIAL_DAYS = Number(process.env.TRIAL_DAYS || 14);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function layout(heading, bodyHtml, unsubUrl) {
  return `<!doctype html><html><body style="margin:0;background:#f7f4ef;font-family:Helvetica,Arial,sans-serif;color:#1d1b18">
<div style="max-width:520px;margin:0 auto;padding:36px 24px">
<p style="font-family:Georgia,serif;font-size:15px;letter-spacing:.04em;margin:0 0 28px">Weeknight Dinners</p>
<h1 style="font-family:Georgia,serif;font-weight:400;font-size:30px;line-height:1.15;margin:0 0 16px">${heading}</h1>
${bodyHtml}
<p style="margin:32px 0 0"><a href="${esc(APP_URL)}" style="display:inline-block;background:#1d1b18;color:#fff;text-decoration:none;padding:14px 24px;border-radius:999px;font-size:15px">Open Weeknight Dinners</a></p>
<p style="font-size:12px;color:#6e675e;margin:40px 0 0">You asked for these reminders. <a href="${esc(unsubUrl)}" style="color:#6e675e">Turn off reminder emails</a>.</p>
</div></body></html>`;
}

async function send(to, subject, html, text, unsubUrl) {
  await ses.send(new SendEmailCommand({
    FromEmailAddress: process.env.FROM_EMAIL,
    Destination: { ToAddresses: [to] },
    Content: {
      Simple: {
        Subject: { Data: subject },
        Body: { Html: { Data: html }, Text: { Data: text + "\n\nTurn off reminder emails: " + unsubUrl } },
        Headers: [
          { Name: "List-Unsubscribe", Value: `<${unsubUrl}>` },
          { Name: "List-Unsubscribe-Post", Value: "List-Unsubscribe=One-Click" },
        ],
      },
    },
  }));
}

async function weekly(sub, prefs, unsubUrl, now) {
  const billing = await getItem(userKey(sub), "BILLING");
  if (!entitlement(billing, now, TRIAL_DAYS).ok) return false;
  if (billing?.lastPlanAt && now - billing.lastPlanAt < 4 * 864e5) return false; // planned recently
  const html = layout("Time to plan this week's dinners",
    `<p style="font-size:16px;line-height:1.6;margin:0">Take a quick look in the fridge, update what you have, and get this week's dinners in a minute.</p>`, unsubUrl);
  await send(prefs.email, "Plan this week's dinners", html, "Time to plan this week's dinners: " + APP_URL, unsubUrl);
  return true;
}

async function nightly(sub, prefs, unsubUrl, now) {
  const billing = await getItem(userKey(sub), "BILLING");
  if (!entitlement(billing, now, TRIAL_DAYS).ok) return false;
  const st = await getItem(userKey(sub), "STATE");
  const recipes = st ? JSON.parse(st.json)?.week?.recipes || [] : [];
  const left = recipes.filter((r) => !r.made);
  if (!left.length || JSON.parse(st.json)?.week?.example) return false;
  const [tonight, next] = left;
  const prep = next?.prepAhead?.[0];
  const html = layout(`Tonight: ${esc(tonight.title)}`,
    `<p style="font-size:16px;line-height:1.6;margin:0 0 12px">${esc(tonight.totalMin)} minutes in all, ${esc(tonight.handsOnMin)} hands-on.</p>` +
    (tonight.serving ? `<p style="font-size:15px;line-height:1.6;margin:0 0 12px;color:#4a453f">${esc(tonight.serving)}</p>` : "") +
    (prep ? `<p style="font-size:15px;line-height:1.6;margin:16px 0 0;padding:14px 16px;background:#efdcd2;border-radius:12px">For tomorrow's ${esc(next.title)}: ${esc(prep)}</p>` : ""),
    unsubUrl);
  await send(prefs.email, "Tonight: " + tonight.title, html, `Tonight: ${tonight.title}\n${APP_URL}`, unsubUrl);
  return true;
}

async function runHour(now) {
  const unsubSecret = await secret("unsubscribe-secret");
  const slots = utcSlots(now);
  for (const kind of ["weekly", "nightly"]) {
    const prefix = kind === "weekly" ? "SLOT#W#" : "SLOT#N#";
    const subs = new Set((await Promise.all(slots[kind].map((s) => queryAll(prefix + s)))).flat().map((i) => i.sk));
    for (const sub of subs) {
      try {
        const prefs = await getItem(userKey(sub), "REMIND");
        if (!prefs?.email || !due(kind, prefs, now)) continue;
        const unsubUrl = `${API_URL}/unsubscribe?u=${encodeURIComponent(sub)}&t=${signToken(sub, unsubSecret)}`;
        const sent = await (kind === "weekly" ? weekly : nightly)(sub, prefs, unsubUrl, now);
        // Mark today as handled either way, so a skipped reminder isn't retried next hour.
        await setFields(userKey(sub), "REMIND", { [kind + "Sent"]: localParts(prefs.tz, now).ymd });
        if (sent) console.log("sent", kind, sub);
      } catch (e) {
        console.error("reminder failed", kind, sub, e);
      }
    }
  }
}

export async function handler() {
  await runHour(Date.now());
}
