# Weeknight Dinners

Plan weeknight dinners from what you already have.

- Choose how many dinners to plan (1 to 7) and add the items already in your kitchen.
- Set must-avoid foods, how you like to eat, your kitchen gear and a hands-on time limit.
- Pick serving options: plain kids' plates set aside before the spice goes in, sauce on the side, build-your-own, all mild, or toddler-safe cuts.
- Every recipe has prep-ahead notes, amounts written into the steps, an ingredient checklist and a to-buy list. "What we're making tonight" only suggests dinners you haven't made, and made dinners go into a recipe box.

- Recipes are written in the spirit of the creators you love (Mary's Whole Life, Nom Nom Paleo and others), but they're original.
- Send the to-buy list to Instacart, or find each item on Amazon.
- Get opt-in reminder emails: a weekly "plan your week" and a daily "tonight's dinner".
- Install it on your home screen.
- Delete your account any time from Settings. That cancels the subscription right away and erases everything stored about you.

New visitors answer three quick questions (what's in the kitchen, who you're feeding, whose recipes you love) and get their first plan straight away. The first 14 days are free; after that it's a monthly subscription through Stripe.

## How it fits together

```
GitHub Pages (index.html)
   │  sign-in ──► Amazon Cognito hosted page (email + password)
   │  API calls with the sign-in token
   ▼
API Gateway (checks the token) ──► Lambda: api.mjs
   │                                 ├─ DynamoDB: settings, week, recipe box, trial, usage
   │                                 ├─ Stripe: checkout and billing portal
   │                                 ├─ starts worker.mjs ──► Claude API (key in Parameter Store)
   │                                 └─ Instacart: shoppable list from the to-buy items
Stripe ──► /stripe/webhook ──► Lambda: webhook.mjs (signature checked) ──► DynamoDB
Every hour ──► Lambda: reminders.mjs ──► Amazon SES emails (one-click unsubscribe)
```

- The Claude API key and Stripe keys sit in AWS Parameter Store and are only read by Lambda. Nothing secret is in this repo or the page.
- Planning runs in the background, and the page checks back every few seconds. That gets around API Gateway's 30-second limit.
- Each person gets a fair-use cap of plans per week (10 by default). Failed plans don't count against it.

## Files

- `index.html`: the page's markup and styles
- `app.js`: the page's behaviour (kept separate so the Content-Security-Policy can block inline scripts)
- `config.js`: public settings the page needs (API address, sign-in client, price, Instacart and Amazon switches)
- `manifest.webmanifest`, `sw.js`, `icons/`: home-screen install
- `backend/template.yaml`: all the AWS resources (AWS SAM)
- `backend/src/`: the Lambda functions
- `backend/test/`: unit tests (`cd backend && npm test`)
- `docs/SETUP.md`: step-by-step deploy guide
