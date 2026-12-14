# Build and deployment status

Local build reviewed on 14 December 2026 (Asia/Kolkata).

- JavaScript syntax checks: passed.
- Backend/security tests: 27 passed. Includes real RS256 signatures, Access issuer/audience/expiry/signature rejection, CSRF origin checks, role scopes, source-column immutability, duplicate/missing PENs, migration idempotency and approval, stale/concurrent saves, uncertain-write reconciliation, export restrictions and identifier preservation.
- Headless Chrome UI regression: passed under the production CSP at widths 1440, 1024, 820, 768, 390 and 320. Tested chart, navigation/register, save, migration preview, Excel download roundtrip, school verification restrictions and viewer forms. Synthetic fixtures only; no real student data used.
- Worker bundle/dry-run deployment: passed. This is not a live deployment of the new application.
- Dependency audit: no high/critical findings after patching jsPDF, unzipper and uuid. Five moderate findings remain in ExcelJS's legacy Node-only archiver/glob dependency chain; see README for exposure and maintenance limits.
- Design skill: `GATE: ERROR (consistency.mjs could not walk 1440, 390; check.mjs could not run (exit 2: check: timed out))`. No gate pass or complete automated visual accessibility audit is claimed. Standalone desktop/mobile captures and functional viewport checks supplement it. No waivers added. Software dashboard, green/sage palette, system typography, restrained entrance/hover motion; landing-page effects and hero section recipes are inapplicable to the requested working register.

## Live account observations

The existing `apss-dropbox-tracking` Worker and all four named encrypted configuration entries were confirmed in the user's signed-in Cloudflare dashboard. No service-account or admin-token secret values were read.

The existing Worker's **SPREADSHEET_ID was updated to the user-supplied target ID**. Cloudflare deployment history showed `Updated secret: SPREADSHEET_ID`, `100% Ready` on 14 December 2026 at 15:10:22 UTC (20:40:22 IST). This configuration-only deployment retained the old Worker code.

## Still required before production

1. Complete Wrangler OAuth login for Worker/Pages deployment (browser sign-in does not authenticate the CLI).
2. Finish Cloudflare Zero Trust onboarding; the dashboard currently offers “Set up Zero Trust before requiring Access sign-in”. Configure Access for the final Pages origin, allow the administrator identity, and record team domain and application audience. Code fails closed while these values are placeholders.
3. Deploy this Worker and Pages Function with the `TRACKING_API` service binding; confirm the actual available Pages hostname matches APP_ORIGIN. `apss-dropbox.pages.dev` is the intended hostname, not a claimed live deployment.
4. Through the Worker, verify service-account Editor capability, actual populated count, reference headers, GID and PEN quality. These live checks have not run yet. No claim is made that the service account already has Editor access to the new spreadsheet.
5. Show the live migration preview to the administrator and obtain approval before changing the sheet. No spreadsheet migration or student write has been performed.
6. Run live role acceptance checks and load-test the populated dataset/concurrent usage. Coordinate direct source-sheet maintenance because Google Sheets has no conditional row write transaction.

The administrator email was explicitly confirmed as `udiseatp1@gmail.com`. Other role permissions are documented assumptions because the original brief stopped during the administrator permission list.
