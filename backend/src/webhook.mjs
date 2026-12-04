// Stripe tells us when someone subscribes, renews, or cancels.
import { readBody, json } from "./lib/http.mjs";
import { getItem, putItem, setFields, secret, userKey } from "./lib/aws.mjs";
import { verifySignature, subscriptionFields, stripe, LIVE_STATUSES } from "./lib/stripe.mjs";

async function userForCustomer(customerId) {
  return customerId ? (await getItem("CUSTOMER#" + customerId, "USER"))?.sub : null;
}

/** Only apply an update newer than the last one stored (Stripe can deliver out of order). */
async function saveBilling(sub, fields, eventCreated) {
  await setFields(userKey(sub), "BILLING", { ...fields, billingUpdatedAt: eventCreated }, {
    condition: "attribute_not_exists(#u) OR #u <= :t",
    names: { "#u": "billingUpdatedAt" },
    values: { ":t": eventCreated },
  }).catch((e) => { if (e.name !== "ConditionalCheckFailedException") throw e; });
}

export async function handler(event) {
  const raw = readBody(event, 1_000_000);
  const sig = event.headers?.["stripe-signature"];
  if (!verifySignature(raw, sig, await secret("stripe-webhook-secret"))) return json(400, { error: "bad signature" });

  const evt = JSON.parse(raw);
  const obj = evt.data?.object || {};
  try {
    if (evt.type === "checkout.session.completed" && obj.mode === "subscription") {
      const sub = obj.client_reference_id;
      if (sub && obj.customer && !(await getItem("DELETED#" + sub, "USER"))) {
        await putItem({ pk: "CUSTOMER#" + obj.customer, sk: "USER", sub });
        await setFields(userKey(sub), "BILLING", { customerId: obj.customer });
      }
    } else if (evt.type.startsWith("customer.subscription.")) {
      const fields = subscriptionFields(obj);
      const sub = obj.metadata?.userSub || (await userForCustomer(fields.customerId));
      if (sub && (await getItem("DELETED#" + sub, "USER"))) {
        // e.g. a checkout finished in another tab after the account was deleted: don't keep charging.
        if (LIVE_STATUSES.has(obj.status) && evt.type !== "customer.subscription.deleted") {
          await stripe(await secret("stripe-secret"), "subscriptions/" + encodeURIComponent(obj.id), null, "DELETE")
            .then(() => console.log("canceled subscription for a deleted account", obj.id))
            // 400/404: already canceled (an older event arriving late). Anything else: 500, so Stripe retries.
            .catch((e) => { if (!/ (400|404):/.test(e.message)) throw e; });
        }
      } else if (sub) {
        if (evt.type === "customer.subscription.deleted") fields.subStatus = "canceled";
        await saveBilling(sub, fields, evt.created);
        if (fields.customerId) await putItem({ pk: "CUSTOMER#" + fields.customerId, sk: "USER", sub });
      } else {
        console.warn("subscription for unknown user", obj.id);
      }
    }
  } catch (e) {
    console.error("webhook failed", evt.type, e);
    return json(500, { error: "retry" }); // Stripe retries
  }
  return json(200, { received: true });
}
