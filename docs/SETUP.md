# Setting up Weeknight Dinners

About an hour, start to finish. Do everything in **Stripe test mode** first; switch to live at the end.

Examples use `ca-central-1` (Montreal). Use the same region everywhere.

## 1. What you need

- An AWS account, with the [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) and [SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) installed, and `aws configure` done.
- A Claude API key from the [Claude Console](https://platform.claude.com/). Set a monthly spend limit there while you're at it.
- A Stripe account.
- This repo on GitHub as `caitlinhalla/weeknight-dinners`.
- An email address on a domain you own for reminder emails (e.g. `hello@weeknightdinners.ca`). You can test with your personal address first.
- Optional: an Instacart Developer Platform API key (step 6b) and an Amazon Associates tag (step 6c).

## 2. Stripe: product and price

1. In Stripe (test mode), go to **Product catalog → Add product**. Name it "Weeknight Dinners" and add a **recurring, monthly** price, e.g. $5.00 CAD.
2. Copy the price ID (`price_...`).
3. Go to **Settings → Billing → Customer portal** and turn it on, with cancelling allowed. This is what "Manage billing" opens.

## 3. Secrets in AWS Parameter Store

The API key and Stripe keys live here, encrypted. They never go in the repo or the page.

```bash
aws ssm put-parameter --region ca-central-1 --type SecureString \
  --name /weeknight-dinners/anthropic-key --value 'sk-ant-...'
aws ssm put-parameter --region ca-central-1 --type SecureString \
  --name /weeknight-dinners/stripe-secret --value 'sk_test_...'
aws ssm put-parameter --region ca-central-1 --type SecureString \
  --name /weeknight-dinners/stripe-webhook-secret --value 'placeholder'
aws ssm put-parameter --region ca-central-1 --type SecureString \
  --name /weeknight-dinners/unsubscribe-secret --value "$(openssl rand -base64 32)"
```

The webhook secret gets its real value in step 5. The unsubscribe secret signs the "turn off reminders" link in emails. It also keys the scrambled email code that stops a deleted account's free trial restarting. Never change it once you have users, or older links stop working and returning emails get a fresh trial.

## 3b. Reminder emails (Amazon SES)

1. In the AWS console, open **Amazon SES** in `ca-central-1` and go to **Identities → Create identity**. Add your domain (best: it adds DKIM records so mail doesn't land in spam), or just your own email address for testing.
2. New SES accounts are in a "sandbox" that can only email verified addresses. Before launch, use **Account dashboard → Request production access**. Say these are transactional reminder emails that people opt into, with one-click unsubscribe.
3. Reminders are opt-in only. People turn them on with "Yes, remind me" or in Settings, and every email has a link to stop them. That's what Canada's anti-spam law (CASL) expects.

## 4. Deploy the backend

```bash
cd backend
sam build
sam deploy --guided
```

Answers for the guided prompts:

- Stack name: `weeknight-dinners`
- Region: `ca-central-1`
- `StripePriceId`: the `price_...` from step 2
- `FromEmail`: your verified sender, e.g. `Weeknight Dinners <hello@weeknightdinners.ca>`
- `AuthDomainPrefix`: something unique, e.g. `weeknight-dinners-ch` (it becomes the sign-in page's address)
- Leave the other parameters as their defaults.
- When SAM warns that **WebhookFunction has no authorization defined**, answer `y`. Stripe calls it, and the code checks Stripe's signature instead.
- Save the answers to `samconfig.toml`, so later deploys are just `sam build && sam deploy`.

When it finishes, it prints **Outputs**: `ApiUrl`, `AuthDomain`, `ClientId` and `StripeWebhookUrl`.

## 5. Stripe webhook

1. In Stripe, go to **Developers → Webhooks → Add endpoint** and paste `StripeWebhookUrl`. Set the endpoint's API version to `2026-11-18.endive`, the version the backend pins in `backend/src/lib/stripe.mjs`. (The Dashboard only offers the latest version. If Stripe has released a newer one, create the endpoint with the API, or update `STRIPE_VERSION` and test.)
2. Select these events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`.
3. Copy the signing secret (`whsec_...`) and store it:

```bash
aws ssm put-parameter --region ca-central-1 --type SecureString --overwrite \
  --name /weeknight-dinners/stripe-webhook-secret --value 'whsec_...'
```

## 6. Connect the page

Put the outputs into `config.js`:

```js
window.APP = {
  apiUrl: "https://abc123.execute-api.ca-central-1.amazonaws.com",
  authDomain: "weeknight-dinners-ch.auth.ca-central-1.amazoncognito.com",
  clientId: "1a2b3c...",
  redirectUri: "https://caitlinhalla.github.io/weeknight-dinners/",
  priceLabel: "$5/month",
};
```

These values are public; there's nothing secret in `config.js`. Commit and push.

The page's Content-Security-Policy (a `<meta>` tag near the top of `index.html`) only lets the page talk to API and sign-in hosts in `ca-central-1`. If you deployed to another region, change `ca-central-1` in that tag too, or every call to the API will be blocked (the browser console says "violates the following Content Security Policy directive").

## 6b. Instacart (optional)

1. Apply for access to the [Instacart Developer Platform](https://docs.instacart.com/developer_platform_api) and create an API key. Start with a development key.
2. Store it: `aws ssm put-parameter --region ca-central-1 --type SecureString --name /weeknight-dinners/instacart-key --value '...'`
3. In `config.js`, set `instacart: true`. "Shop this list on Instacart" sends the to-buy list to Instacart, which opens a page where the person picks a store and adds everything to their cart.
4. When Instacart gives you a production key, update the parameter and deploy with `--parameter-overrides InstacartBaseUrl=https://connect.instacart.com`.

Instacart's docs don't say whether this works with Canadian stores, so test it with a Canadian address before you advertise it.

## 6c. Amazon (optional)

Amazon has no public API for adding groceries to someone's cart, so each to-buy item gets a "Find on Amazon" link that searches Amazon.ca groceries. To earn commission on those purchases, join [Amazon Associates Canada](https://associates.amazon.ca/) and put your tag in `config.js` as `amazonTag`. Change `amazonDomain` to `amazon.com` for US users.

## 7. Turn on GitHub Pages

In the repo, go to **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, then **main** and **/ (root)**. After a minute it's live at https://caitlinhalla.github.io/weeknight-dinners/.

## 8. Try it

1. Open the site, tap **Start your free two weeks**, and create an account. Cognito emails a code.
2. Add a few pantry items and plan 2 dinners. Your 14-day free trial starts now.
3. Tap **Yes, remind me** on the reminder card. In Settings, set the daily email for the next hour and check that it arrives (the sender runs a couple of minutes past each hour). Its "Turn off reminder emails" link opens a page with a button; nothing changes until you press it.
4. Tap **Subscribe** and pay with Stripe's test card `4242 4242 4242 4242` (any future date, any CVC). You'll come back to the page as "Subscribed".
5. Tap **Manage billing** and cancel. The banner should show the end date.
6. With a second test account that has subscribed, open **Settings → Delete my account → Delete everything**. Check that the subscription shows as cancelled in Stripe, the user is gone from the Cognito user pool, and the table has no `USER#<sub>` items left (only a `DELETED#<sub>` marker, which expires after 90 days, and a `TRIAL#...` marker, which expires after a year). Then sign up again with the same email, or a Gmail alias of it like `you+test@gmail.com`: the page should show the original trial carrying on (or ended), not a fresh 14 days.

To test the end of the free trial without waiting, open the DynamoDB table in the AWS console, find your `BILLING` item, and set `trialStartedAt` to a time 15 days ago, in milliseconds.

## 9. Going live

1. Create the product and price again in Stripe **live** mode, plus a live webhook (step 5) and the customer portal.
2. Update the parameters: `stripe-secret` gets `sk_live_...` and `stripe-webhook-secret` gets the live `whsec_...`.
3. Run `sam deploy --parameter-overrides StripePriceId=price_live...`. This also picks up the new secrets, since running functions cache them.

## Costs and limits to know

- **Claude**: each plan is one request to Claude Sonnet 5.5, roughly 5–10¢ for four dinners. With the default fair-use cap of 10 plans or swaps per person per week, a very heavy user costs a few dollars a month. Change `WeeklyLimit` or `ClaudeModel` with `sam deploy --parameter-overrides`.
- **AWS**: Lambda, API Gateway and DynamoDB cost pennies at this size. Cognito has a free tier for monthly active users. SES charges a small amount per thousand emails.
- **Sign-up emails**: Cognito's built-in email can only send a small number of emails a day. Before launching widely, connect Amazon SES under the user pool's **Messaging** settings.
- A failed plan doesn't count against someone's week.

## Changing things later

- Free trial length: `TrialDays` (and `trialDays` in `config.js`, so the page says the same)
- Fair-use cap: `WeeklyLimit`
- Model: `ClaudeModel`
- Price: create a new Stripe price and deploy with the new `StripePriceId`. Existing subscribers stay on their old price.
- Price shown on the page: `priceLabel` in `config.js`
