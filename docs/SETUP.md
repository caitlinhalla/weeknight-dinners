# Setting up Weeknight Dinners

About an hour, start to finish. Do everything in **Stripe test mode** first; switch to live at the end.

Examples use `ca-central-1` (Montreal). Use the same region everywhere.

## 1. What you need

- An AWS account, with the [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) and [SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) installed, and `aws configure` done.
- A Claude API key from the [Claude Console](https://platform.claude.com/). Set a monthly spend limit there while you're at it.
- A Stripe account.
- This repo on GitHub as `caitlinhalla/weeknight-dinners`.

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
```

The webhook secret gets its real value in step 5.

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
- `AuthDomainPrefix`: something unique, e.g. `weeknight-dinners-ch` (it becomes the sign-in page's address)
- Leave the other parameters as their defaults.
- When SAM warns that **WebhookFunction has no authorization defined**, answer `y`. Stripe calls it, and the code checks Stripe's signature instead.
- Save the answers to `samconfig.toml`, so later deploys are just `sam build && sam deploy`.

When it finishes, it prints **Outputs**: `ApiUrl`, `AuthDomain`, `ClientId` and `StripeWebhookUrl`.

## 5. Stripe webhook

1. In Stripe, go to **Developers → Webhooks → Add endpoint** and paste `StripeWebhookUrl`.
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

## 7. Turn on GitHub Pages

In the repo, go to **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, then **main** and **/ (root)**. After a minute it's live at https://caitlinhalla.github.io/weeknight-dinners/.

## 8. Try it

1. Open the site, tap **Start free week**, and create an account. Cognito emails a code.
2. Add a few pantry items and plan 2 dinners. Your free week starts now.
3. Tap **Subscribe** and pay with Stripe's test card `4242 4242 4242 4242` (any future date, any CVC). You'll come back to the page as "Subscribed".
4. Tap **Manage billing** and cancel. The banner should show the end date.

To test the end of the free week without waiting, open the DynamoDB table in the AWS console, find your `BILLING` item, and set `trialStartedAt` to a time 8 days ago, in milliseconds.

## 9. Going live

1. Create the product and price again in Stripe **live** mode, plus a live webhook (step 5) and the customer portal.
2. Update the parameters: `stripe-secret` gets `sk_live_...` and `stripe-webhook-secret` gets the live `whsec_...`.
3. Run `sam deploy --parameter-overrides StripePriceId=price_live...`. This also picks up the new secrets, since running functions cache them.

## Costs and limits to know

- **Claude**: each plan is one request to Claude Sonnet 5.5, roughly 5–10¢ for four dinners. With the default fair-use cap of 10 plans or swaps per person per week, a very heavy user costs a few dollars a month. Change `WeeklyLimit` or `ClaudeModel` with `sam deploy --parameter-overrides`.
- **AWS**: Lambda, API Gateway and DynamoDB cost pennies at this size. Cognito has a free tier for monthly active users.
- **Sign-up emails**: Cognito's built-in email can only send a small number of emails a day. Before launching widely, connect Amazon SES under the user pool's **Messaging** settings.
- A failed plan doesn't count against someone's week.

## Changing things later

- Free week length: `TrialDays`
- Fair-use cap: `WeeklyLimit`
- Model: `ClaudeModel`
- Price: create a new Stripe price and deploy with the new `StripePriceId`. Existing subscribers stay on their old price.
- Price shown on the page: `priceLabel` in `config.js`
