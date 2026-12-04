// Filled in after deploying the backend (see docs/SETUP.md). These values are public; no secrets here.
window.APP = {
  apiUrl: "",        // ApiUrl output, e.g. https://abc123.execute-api.ca-central-1.amazonaws.com
  authDomain: "",    // AuthDomain output, e.g. weeknight-dinners.auth.ca-central-1.amazoncognito.com
  clientId: "",      // ClientId output
  redirectUri: "https://caitlinhalla.github.io/weeknight-dinners/",
  priceLabel: "$5/month",
  trialDays: 14,     // keep in step with the backend's TrialDays
  instacart: false,  // true once the Instacart API key is in Parameter Store
  amazonDomain: "amazon.ca",
  amazonTag: "",     // optional Amazon Associates tag, e.g. "weeknightdin-20"
};
