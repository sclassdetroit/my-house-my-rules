# iOS release setup (GitHub Actions)

There is no Mac in this project. iOS builds run on GitHub's macOS runners.

| Workflow | File | Needs Apple account? | What it does |
|---|---|---|---|
| iOS simulator build | `.github/workflows/ios-simulator.yml` | No | Runs on every push touching `client/**`. Builds the app unsigned for the simulator, boots it, launches it and saves a screenshot (artifact `ios-simulator-screenshots`). |
| iOS TestFlight upload | `.github/workflows/ios-testflight.yml` | **Yes** (paid Apple Developer Program) | Manual only (Actions tab → "iOS TestFlight upload" → Run workflow). Builds a signed App Store archive and uploads it to App Store Connect / TestFlight. |

## Repo secrets for the TestFlight workflow

GitHub → repo → Settings → Secrets and variables → Actions → **New repository secret**.
(The job runs in an environment called `app-store`; GitHub creates it on first run, and repo-level secrets are available to it. If you want an approval click before each upload, add "Required reviewers" to that environment.)

Always required:

| Secret name | What to paste |
|---|---|
| `APPLE_TEAM_ID` | 10-character Team ID. developer.apple.com → Account → Membership details. |
| `APP_STORE_CONNECT_API_KEY_ID` | Key ID of the API key (e.g. `ABC123DEFG`). |
| `APP_STORE_CONNECT_API_ISSUER_ID` | Issuer ID (a UUID shown above the keys list). |
| `APP_STORE_CONNECT_API_KEY_P8` | The full contents of the downloaded `AuthKey_XXXX.p8` file, including the `-----BEGIN PRIVATE KEY-----` lines. (A base64 copy also works.) |

Only for `signing = manual` (not needed for the default `cloud` option):

| Secret name | What to paste |
|---|---|
| `IOS_DIST_CERT_P12_BASE64` | Apple Distribution certificate exported as .p12, then `base64 -i cert.p12 \| pbcopy`. |
| `IOS_DIST_CERT_PASSWORD` | The password you set when exporting the .p12. |
| `IOS_PROVISIONING_PROFILE_BASE64` | App Store provisioning profile for the bundle ID, base64-encoded. |

Repo **variables** (Settings → Secrets and variables → Actions → Variables tab). Not secret, all optional except the first:

| Variable | Value |
|---|---|
| `VITE_SUPPORT_EMAIL` | **Set this before shipping.** A real inbox you check. It is shown in the app's About screen. Without it the app shows `sclassdetroit@icloud.com`. |
| `VITE_SERVER_URL` | Defaults to `https://my-house-my-rules.onrender.com`. |
| `VITE_WEB_URL` | Defaults to `https://whimsical-pika-395013.netlify.app` (used for invite links and the hosted privacy/terms pages). |
| `IOS_BUNDLE_ID` | Defaults to `com.myhousemyrules.app`. |

## In-app purchases (paid packs)

Pricing: app + Main pack free; After Dark, Couples, Filthy Secrets, Group Chat Leaked, Family Reunion, Clocked In, Freaky Friday are $3.99 one-time each; **All Access** is $9.99/month and unlocks every expansion, including future packs. Whatever the room's **host** owns unlocks for everyone in that room.

* **Single config file:** `server/purchases.config.json` holds the bundle id, the free packs, each pack's product id, and the All Access product id. The server reads it, and the iPhone app imports it at build time. Change ids only there.
* **Plugin:** [`@capgo/native-purchases`](https://github.com/Cap-go/capacitor-native-purchases) (StoreKit 2, Capacitor 9, no third-party account). RevenueCat would also work, but it needs an account and another SDK, and wasn't needed here.
* **App code:** `client/src/lib/purchases.js` (load prices, buy, restore, read owned purchases), `client/src/components/PacksStore.jsx` (the Packs store screen). The lobby shows locked packs with a 🔒. Tapping one opens the store.
* **Server code:** `server/utils/purchases.js`. The app sends its StoreKit 2 signed transactions (JWS) with socket event `syncPurchases`. The server verifies each one **offline** with Apple's official `@apple/app-store-server-library` against Apple's root certificates in `server/certs/` (Apple Root CA G2 and G3). It checks the bundle id, the product id, the revocation (refund) date and, for All Access, the expiry date. The result is kept on the player for the session, and identical JWS strings are cached. The host's entitlements decide which packs the room can select (`selectPacks`). Locked packs are also removed when the game starts. Main and imported custom packs are always free.
* **Tests:** `cd server && npm test` (uses a test-only fake certificate chain in `server/test/fixtures/` to sign real-format JWS. The real Apple roots reject those).

### Server environment variables (Render → my-house-my-rules → Environment)

| Variable | Default | Meaning |
|---|---|---|
| `ENFORCE_PURCHASES` | off | **Leave off until the App Store version is live.** Off means every pack is free for everyone, the same as the current web game. On means expansions are locked unless the host has verified purchases. |
| `APPLE_APP_ID` | unset | The app's numeric Apple ID (App Store Connect → App Information → Apple ID). Optional. It isn't needed for checking transactions, but set it when you have it. |
| `ALLOW_XCODE_PURCHASES` | off | Development only. It accepts purchases made with the Xcode StoreKit test file, which are **not signed by Apple**. Never turn it on in production. |

Accepted environments: **Production** and **Sandbox**. Sandbox is accepted because TestFlight testers and Apple's reviewers buy in Sandbox. It means sandbox testers get packs without paying, which is normal.

**What web (browser) hosts see when `ENFORCE_PURCHASES` is on:** Main and custom imports work as before. The expansions are listed with a 🔒 and "Unlocks in the iPhone app". Tapping one opens a sheet explaining that packs are sold in the iPhone app and that a host on the iPhone unlocks them for the whole room, browser players included. There's no web checkout, which Apple requires. Guests never need to buy anything, on the web or the iPhone.

### Testing purchases before the Apple account is active (StoreKit test file)

`client/ios/App/App/Products.storekit` defines all five products at the right prices, and the shared Xcode scheme (`App.xcscheme`) points **Run** at it. On a Mac: `cd client && npm run ios:sync && npm run ios:open`, then press Run on a simulator, and the Packs store shows local test prices you can "buy" for free (Debug → StoreKit → Manage Transactions to refund or expire). To unlock packs on a local server with those test purchases, run the server with `ENFORCE_PURCHASES=true ALLOW_XCODE_PURCHASES=true` and point the app at it (`VITE_SERVER_URL`). The StoreKit file only applies when launching from Xcode. CI builds and TestFlight use the real App Store or Sandbox.

### TestFlight / Sandbox testing (once the account is active)

1. Create the products (see app-store.md → "In-app purchases and subscription") and accept the Paid Apps Agreement.
2. App Store Connect → Users and Access → Sandbox → Test Accounts → **+** to make a sandbox tester (or just use TestFlight: TestFlight purchases are free and use Sandbox automatically).
3. Install the TestFlight build, then open **Packs** and buy a pack. Sandbox subscriptions renew every few minutes (1 month = 5 minutes) and stop after a few renewals, which is good for testing expiry.
4. With a test server that has `ENFORCE_PURCHASES=true`, host a room and check that the bought pack is unlocked for a friend who joins from a browser.

## Signing modes

* **cloud (default)**: the archive is built unsigned, then Xcode signs it with a cloud-managed distribution certificate using the API key. The API key must have the **Admin** role (or App Manager plus cloud-signing access). Easiest, no certificates to handle.
* **manual**: you supply a .p12 and provisioning profile (secrets above). Use only if cloud signing fails.

Build numbers come from the GitHub run number, so each upload is higher than the last. `marketing_version` (e.g. 1.0.0) is a workflow input.

## Checks done so far

* Simulator workflow: green on `homey/ios-app` (app compiles, installs, launches on an iPhone simulator, first screen is the 18+ gate).
* Paid packs: server unit tests pass (`server/npm test`, 12 tests covering verified/forged JWS, expired subscriptions, revoked purchases, the host-unlocks-the-room rule, and the flag off/on). The StoreKit purchase flow itself can only be tried from Xcode (StoreKit file) or TestFlight.
* The TestFlight workflow has **never been run** (it can't be without the Apple account). Expect to fix small things on the first real run, mostly signing.
