# Weeknight Dinners

A family dinner planner. People say how many dinners they want, what's already in their kitchen, their must-avoids, serving options for picky eaters and the recipe creators they love; Claude writes original recipes with prep-ahead notes and amounts inside the steps. 14-day free trial, then a monthly Stripe subscription.

Owner: Caitlin (GitHub `caitlinhalla`). It grew out of her own weekly meal planning with Claude.

## Layout

- `index.html` + `app.js` – the front end: one page, vanilla JS, no build step. Hosted on GitHub Pages. Keep scripts in `app.js`: the Content-Security-Policy in `index.html` blocks inline scripts, and its `connect-src` names the `ca-central-1` API and sign-in hosts.
- `config.js` – public settings (API URL, Cognito domain and client id, price label, trial days, Instacart/Amazon switches). Never put secrets here.
- `manifest.webmanifest`, `sw.js`, `icons/` – home-screen install. Bump `CACHE` in `sw.js` when shell files change.
- `backend/` – AWS SAM app (Node 22, ES modules, no npm dependencies beyond the AWS SDK that Lambda provides).
  - `src/api.mjs` – signed-in routes (Cognito JWT checked by API Gateway) plus the public `/unsubscribe`.
  - `src/worker.mjs` – runs one plan in the background (avoids API Gateway's 30 s limit); the page polls `/jobs/{id}`.
  - `src/webhook.mjs` – Stripe webhook, signature checked in code.
  - `src/reminders.mjs` – hourly scheduled sender for opt-in reminder emails via SES.
  - `src/lib/` – pure logic (prompt and schema, trial rules, Stripe helpers, reminder time zones, Instacart body) plus thin AWS wrappers.
- `docs/SETUP.md` – step-by-step deploy guide.

## Commands

- Tests: `cd backend && npm test` (Node's built-in test runner; pure logic only, no AWS needed)
- Lint the template: `cfn-lint backend/template.yaml`
- Deploy: `cd backend && sam build && sam deploy` (first time: `sam deploy --guided`, see docs/SETUP.md)
- Preview the page: `python3 -m http.server 8765` from the repo root. Without values in `config.js` it shows the example week and says planning isn't connected.

## Decisions (and why)

- **Serverless AWS** (Cognito, API Gateway HTTP API, Lambda, DynamoDB single table, SSM Parameter Store, SES, EventBridge Scheduler). Chosen for near-zero cost at zero users. Page stays on GitHub Pages.
- **Claude API key only ever in Parameter Store**, read by Lambda. Structured outputs (`output_config.format` with a JSON schema) so plans always parse. Model is the `ClaudeModel` parameter.
- **14-day trial**: a weekly-rhythm app needs two planning cycles to show its value. Starts at the first plan, not at sign-up.
- **Fair-use cap**: `WeeklyLimit` plans or swaps per person per ISO week (default 10); failed plans are released.
- **Retention**: the biggest churn reason for subscription apps is not using them enough, so: three-question first run straight into a plan, opt-in weekly "plan your week" and nightly "tonight's dinner" emails, recipe box that grows over time. Avoid discount-led and streak/badge features.
- **Plans run at effort `medium`** with `fallbacks: "default"`: thinking is billed and slows plans, but must-avoid checks deserve more than `low`. The Claude call times out at 240 s, the worker at 600 s, and the worker has no async retries (a retry would bill Claude twice).
- **Reminders are opt-in only** with one-click unsubscribe (CASL). Never email without consent. The unsubscribe GET only shows a confirm button and the POST does the work, because mail scanners open links.
- **Sync**: the first sync on a device lets the account's saved copy win (pantry items and recipe box merged in), so taps made before signing in can't overwrite the account. After that the newer copy wins.
- **Checkout** sends people who already have a subscription to the billing portal, never into a second subscription.
- **Delete my account** (`DELETE /account`) runs in this order: cancel every live Stripe subscription, write a `DELETED#<sub>` marker (90-day TTL) so the webhook ignores late events and cancels any subscription that appears afterwards, erase all `USER#<sub>` items plus slot and customer mappings, then remove the Cognito user. Stripe keeps its own customer and invoice records for tax.
- **No trial reset on re-signup**: deleting an account keeps a `TRIAL#<HMAC of the normalised email>` item (trial start only, 1-year TTL; key from `unsubscribe-secret`). A new account with that email inherits the original trial start on its first `/me` or `/plan`. Normalising drops `+tags` everywhere and dots for Gmail. A keyed hash, not a plain one, because emails are guessable. The delete confirm tells people about it.
- **Stripe API version is pinned** (`STRIPE_VERSION` in `src/lib/stripe.mjs`). The webhook endpoint must use the same version; change both together.
- **Instacart**: Developer Platform "shopping list" link from the to-buy items. Canadian store coverage is unconfirmed.
- **Amazon**: no public cart API, so "Find on Amazon" search links (optional Associates tag).
- **Inspiration creators** (Mary's Whole Life, Nom Nom Paleo, ...): cook in their spirit but never reproduce or name their recipes.
- **Positioning**: for parents of picky eaters. Headline "Stop cooking two dinners": one pot, with the kids' plain plate set aside before the spice goes in. The generic "AI meal planner" space is crowded, so lead with this split, not with AI. Never promise the kids will eat it. Use "picky eaters" in search text (meta description) but warmer words ("kids who like things plain") in headlines. The product name is still open: Cupboard, Ladle, Larder, Simmer, Sous and Hearth are crowded; Trivet and Tureen were the least crowded but weren't liked.
- **Look**: warm editorial (Cormorant Garamond + Jost, paper background, blush accent) with plain Material-style controls. Elegant but simple; busy parents first.

## Recipe rules the prompt enforces

Must-avoids are strict (watch hidden sources). Use what they have first; mark only missing items `need: true`. Amounts inside steps. Prep-ahead notes. Serving options, e.g. plain kids' plates set aside before sauces or strong spices, with a mild shared base and bold flavours in an adults-only finish. Favour hands-off methods and their kitchen gear.

## Open items

- Deploy the backend and fill in `config.js` (docs/SETUP.md).
- SES: verify a sending domain and request production access.
- Instacart: apply for a key; test with a Canadian address.
- Stripe: test mode end to end, then live product, price and webhook.
- Settle the price (`priceLabel` and the Stripe price). Research suggests it could sit above $5.
