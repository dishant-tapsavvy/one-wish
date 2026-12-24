<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/8b7ebf99-a742-4973-9ae2-6aef6d251ec0

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Deploy to Vercel

Vercel builds the frontend with `npm run build` into `dist`. The `api/[...path].ts`
function forwards `/api/*` requests to the Express API used by the local server.

In the Firebase Console, add your deployed hostname (for example,
`my-wish-together.vercel.app`, without `https://`) under **Authentication → Settings →
Authorized domains**. Google sign-in will fail with `auth/unauthorized-domain` until
this is done.

Add payment and translation credentials under **Vercel → Project Settings → Environment
Variables**, not in source code:

- `STRIPE_SECRET_KEY` for Stripe checkout
- `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` for Razorpay checkout
- `PAYMENTS_ENABLED=true` and `VITE_PAYMENTS_ENABLED=true` to enable checkout (payments are disabled by default)
- `GEMINI_API_KEY` for wish translation

While payments are disabled, users can sign in with Google to get free access and create connections.

After changing Vercel environment variables, redeploy the project for them to take effect.

## Wish and invite flow

The simplified experience lets guests save a wish locally, then sign in to sync it and create invite links. Both the sender and recipient choose a display name and either allow browser location access or enter a city. City lookup uses OpenStreetMap Nominatim; the invite stores the city and a blurred map point, not exact GPS coordinates. Accepted connections and their names/locations are visible only to the two participants. It uses `simple_wishes` and `wish_invites` and does not read or migrate legacy collections.

## Deploy Firestore rules

The app requires the repository's authenticated Firestore rules for wish creation and invite acceptance.
After creating the default Firestore database in Firebase project `one-wish-4f01f`,
deploy the rules from the repository root:

```sh
npx firebase-tools deploy --only firestore:rules --project one-wish-4f01f
```

Sign in to Firebase CLI if prompted. Confirm deployment in **Firebase Console →
Firestore Database → Rules**. Do not use open test-mode rules in production.
