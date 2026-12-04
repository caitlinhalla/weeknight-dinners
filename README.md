# Weeknight Dinners

Plan weeknight dinners from what you already have.

- Choose how many dinners to plan (1 to 7) and add the items already in your kitchen.
- Set must-avoid foods, how you like to eat, your kitchen gear and a hands-on time limit.
- Pick serving options: plain kids' plates set aside before the spice goes in, sauce on the side, build-your-own, all mild, or toddler-safe cuts.
- Every recipe has prep-ahead notes, amounts written into the steps, an ingredient checklist and a to-buy list. "What we're making tonight" only suggests dinners you haven't made, and made dinners go into a recipe box.

The first week of plans is free; after that it's a monthly subscription through Stripe.

## How it fits together

```
GitHub Pages (index.html)
   │  sign-in ──► Amazon Cognito hosted page (email + password)
   │  API calls with the sign-in token
   ▼
API Gateway (checks the token) ──► Lambda: api.mjs
   │                                 ├─ DynamoDB: settings, week, recipe box, trial, usage
   │                                 ├─ Stripe: checkout and billing portal
   │                                 └─ starts worker.mjs ──► Claude API (key in Parameter Store)
Stripe ──► /stripe/webhook ──► Lambda: webhook.mjs (signature checked) ──► DynamoDB
```

- The Claude API key and Stripe keys sit in AWS Parameter Store and are only read by Lambda. Nothing secret is in this repo or the page.
- Planning runs in the background, and the page checks back every few seconds. That gets around API Gateway's 30-second limit.
- Each person gets a fair-use cap of plans per week (10 by default). Failed plans don't count against it.

## Files

- `index.html`: the whole page
- `config.js`: public settings the page needs (API address, sign-in client)
- `backend/template.yaml`: all the AWS resources (AWS SAM)
- `backend/src/`: the Lambda functions
- `backend/test/`: unit tests (`cd backend && npm test`)
- `docs/SETUP.md`: step-by-step deploy guide
