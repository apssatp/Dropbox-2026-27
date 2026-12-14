# Build and deployment status

Local build reviewed on 14 December 2026 (Asia/Kolkata).

- JavaScript syntax checks: passed.
- Backend/security tests: 27 passed. Includes real RS256 signatures, Access issuer/audience/expiry/signature rejection, CSRF origin checks, role scopes, source-column immutability, duplicate/missing PENs, migration idempotency and approval, stale/concurrent saves, uncertain-write reconciliation, export restrictions and identifier preservation.
- Headless Chrome UI regression: passed under the production CSP at widths 1440, 1024, 820, 768, 390 and 320. Tested chart, navigation/register, save, migration preview, Excel download roundtrip, school verification restrictions and viewer forms. Synthetic fixtures only; no real student data used.
- Worker bundle/dry-run deployment: passed. The new application has now been deployed; current status is recorded below.
- Dependency audit: no high/critical findings after patching jsPDF, unzipper and uuid. Five moderate findings remain in ExcelJS's legacy Node-only archiver/glob dependency chain; see README for exposure and maintenance limits.
- Design skill: `GATE: ERROR (consistency.mjs could not walk 1440, 390; check.mjs could not run (exit 2: check: timed out))`. No gate pass or complete automated visual accessibility audit is claimed. Standalone desktop/mobile captures and functional viewport checks supplement it. No waivers added. Software dashboard, green/sage palette, system typography, restrained entrance/hover motion; landing-page effects and hero section recipes are inapplicable to the requested working register.

## Live account observations

The existing `apss-dropbox-tracking` Worker and all four named encrypted configuration entries were confirmed in the user's signed-in Cloudflare dashboard. No service-account or admin-token secret values were read.

The existing Worker's **SPREADSHEET_ID was updated to the user-supplied target ID**. Cloudflare deployment history showed `Updated secret: SPREADSHEET_ID`, `100% Ready` on 14 December 2026 at 15:10:22 UTC (20:40:22 IST). This configuration-only deployment retained the old Worker code.

## Still required before production

1. The account owner must complete Cloudflare Zero Trust activation. The Free plan checkout currently requests billing details, terms acceptance, and authorization for usage beyond free limits. No billing information, terms acceptance or activation was submitted by the agent. The user explicitly chose to continue with Access and complete this form personally.
2. After activation, configure Access for the production Pages hostname and allow `udiseatp1@gmail.com`. Set the team domain and application audience in `wrangler.worker.jsonc`, then redeploy the Worker. These remain placeholders; student requests fail closed.
3. Live connection verification through a temporary Cloudflare remote Worker preview has succeeded for the replacement spreadsheet: Master found, required GID matched, populated student records counted, and no missing or duplicate PENs found. Google Drive API was enabled in the existing project after the owner's approval of its terms. The owner then explicitly approved granting the existing Worker service account Editor access and removing public link sharing. Named sharing was preserved. A fresh Worker check returned `editorAccess: verified`, `serviceAccountRole: writer`, and Drive HTTP 200; Drive metadata separately confirmed no `anyone` permission remains. No student records or columns were changed. No student records or credential values were added to source control. Aggregate counts are reported privately to the owner rather than included here.
4. Show the live migration preview to the administrator and obtain approval before changing the sheet. No spreadsheet migration or student write has been performed.
5. Run live role acceptance checks and load-test the populated dataset/concurrent usage. Coordinate direct source-sheet maintenance because Google Sheets has no conditional row write transaction.

The administrator email was explicitly confirmed as `udiseatp1@gmail.com`. Other role permissions are documented assumptions because the original brief stopped during the administrator permission list.

## Current hosted deployment

- Wrangler OAuth login is complete for the existing account with Worker/Pages deployment permissions.
- Worker `apss-dropbox-tracking` deployed as version `7a55b32d-99e5-40fd-852b-22f2e90cd7b3`, preserving existing encrypted secrets and adding the `REGISTRY` Durable Object binding.
- Pages project `apss-dropbox` created and deployed to **https://apss-dropbox.pages.dev**, production branch `main`, deployment `8bd108a1-799c-4987-8313-d852e203bf6a`.
- Pages `TRACKING_API` service binding is configured through root `wrangler.jsonc`. The Worker has its own `wrangler.worker.jsonc`; commands in package.json select the correct configuration. Preview deployments have no production Worker binding.
- Live verification: `/` returns HTTP 200 with the application HTML; `/api/health` returns HTTP 200 from the Worker through Pages; `/api/students` returns HTTP 503 with “Cloudflare Access is not configured.” No student data is exposed by these checks.
- Google Sheets REST API use is available without additional API charges: https://developers.google.com/workspace/sheets/api/limits#pricing. This is separate from Cloudflare Zero Trust account activation.
