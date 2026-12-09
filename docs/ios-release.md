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

## Signing modes

* **cloud (default)**: the archive is built unsigned, then Xcode signs it with a cloud-managed distribution certificate using the API key. The API key must have the **Admin** role (or App Manager plus cloud-signing access). Easiest, no certificates to handle.
* **manual**: you supply a .p12 and provisioning profile (secrets above). Use only if cloud signing fails.

Build numbers come from the GitHub run number, so each upload is higher than the last. `marketing_version` (e.g. 1.0.0) is a workflow input.

## Checks done so far

* Simulator workflow: green on `homey/ios-app` (app compiles, installs, launches on an iPhone simulator, first screen is the 18+ gate).
* The TestFlight workflow has **never been run** (it can't be without the Apple account). Expect to fix small things on the first real run, mostly signing.
