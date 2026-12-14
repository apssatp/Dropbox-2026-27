# APSS Drop Box Student Tracking · 2026–27

**[Open the application](https://apss-dropbox.pages.dev/)**

The GitHub Pages address redirects to the Cloudflare-hosted application. This README is project documentation. Student access requires completion of Cloudflare Access setup.

Vanilla HTML/CSS/JavaScript frontend on Cloudflare Pages. Existing `apss-dropbox-tracking` Worker handles every student read and write using Google Sheets REST v4 and service account RS256 OAuth. Master remains the student database. A SQLite-backed Durable Object stores only authorization, migration approvals, audit metadata, and write reconciliation hashes.

The supplied requirements ended in the administrator permission list. Implemented role defaults below are explicit assumptions and can be changed before rollout.

| Role | View scope | Tracking updates | Verification | Manage users / schema | Exports |
|---|---|---|---|---|---|
| District administrator | District | Yes | Yes | Yes | Explicit grant |
| MEO | Assigned original block codes | Yes | Yes | No | Explicit grant |
| School operator | Assigned original UDISE codes | Yes | No | No | Explicit grant |
| Viewer | Assigned original block codes | No | No | No | Explicit grant |

School and mandal authorization always uses original school/block codes, never an editable present-school field. The first administrator starts with export disabled. Subsequent access is provisioned by an administrator; signing in alone grants no student access. The final active administrator cannot be disabled or demoted.

## Local build and checks

Run `npm run preview` and open `http://127.0.0.1:4173` for a loopback-only interactive preview with 24 clearly labeled synthetic student records. Dashboard, filtering, tracking saves, exports, users and simulated migration operate entirely in memory. Restarting resets preview changes. It does not read secrets or contact Google and is not included in the Pages output. The actual spreadsheet ID remains configured for production.

```powershell
npm ci
npm run check
npm test
npm run build
npx wrangler deploy --config wrangler.worker.jsonc --dry-run --outdir .wrangler/dry-run
```

`npm run dev` serves the API; it deliberately does not bypass authentication for local development. `.dev.vars.example` documents local secret names. Do not place actual credentials in this repository or the chat. Browser regression tests use synthetic, in-memory API fixtures and do not contact Google.

For an account-owner connection check while staff Access setup is pending, run `npx wrangler dev scripts/check-sheets.worker.js --config wrangler.worker.jsonc --remote --ip 127.0.0.1 --port 8788 --inspector-port 0 --show-interactive-dev-session=false`, then GET `http://127.0.0.1:8788/connection-check`. This temporary Cloudflare preview uses the existing encrypted Worker bindings and reports only connection flags, aggregate PEN quality and proposed schema changes. It performs no writes and returns no student records. Stop the process after checking. Never deploy this diagnostic entry point as the production Worker, expose its local port with a tunnel, or publish remote-preview access tokens. The deployed production API keeps its normal Access checks.

## Existing deployment configuration

- Account: `571d01a8753864c5fd73205883e9c458`
- Worker: `apss-dropbox-tracking`
- Existing endpoint: https://apss-dropbox-tracking.udiseatp1.workers.dev
- Google project: `dropbox-2026-267` (reuse; do not create a project or service account unnecessarily)
- Target spreadsheet: `1FTlgPmlqrfooSo8fnBd_aJ6G4XWG5NjPytlRJDEyZP0`
- Tab: `Master`, GID `38446499`

Keep the existing `GOOGLE_SERVICE_ACCOUNT` secret. Replace only the `SPREADSHEET_ID` secret with the target ID and ensure `SHEET_NAME` is `Master`. `ADMIN_TOKEN` is not consumed by this application and cannot bypass authentication. Never print secret values. Deploying the Worker with Wrangler preserves existing secrets, but review the existing deployment/bindings and save a rollback version first.

## Deploy in this order

1. Complete local checks. Review the source and role assumptions. Preserve an existing Worker rollback version. Configure non-secret Access and origin variables in `wrangler.worker.jsonc`. Root `wrangler.jsonc` configures Pages and its production `TRACKING_API` binding; preview deployments deliberately have no production service binding.
2. Use the existing Google Cloud project. Enable **Google Sheets API** and **Google Drive API** (the latter is only for the read-only Editor capability check). In the target spreadsheet's Share dialog, confirm the existing service account is an **Editor**. Its email is visible to the owner in Google IAM/Share; do not copy private keys into the frontend. The app requests only Sheets access and Drive metadata read access.
3. Complete Cloudflare Zero Trust onboarding. For the requested Pages hostname, first publish the frontend with `npm run deploy:pages` (before binding the production API, it can show no student data). Use Pages → Settings → Enable access policy. In Access, change the generated preview application's wildcard hostname to the production `apss-dropbox.pages.dev` hostname, then enable the preview policy again so both are protected. Follow [Cloudflare's Pages hostname Access instructions](https://developers.cloudflare.com/pages/platform/known-issues/#enable-access-on-your-pagesdev-domain). Set an explicit allowlist initially containing `udiseatp1@gmail.com`; require MFA at the identity provider, use short sessions, and add no bypass policy. The production Access issuer/team domain and application AUD go in `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`. These are public configuration, not credentials.
4. Set `APP_ORIGIN` to the exact HTTPS Pages origin (no trailing slash), and `BOOTSTRAP_ADMIN_EMAIL` to the verified district administrator's sign-in email. The bootstrap email only applies before registry initialization; later user changes are controlled by the registry.
5. Authenticate Wrangler to the existing account with `npx wrangler login`. Do not export or paste OAuth tokens. Update the known non-credential identifier through `npx wrangler secret put SPREADSHEET_ID --config wrangler.worker.jsonc`. Enter the target spreadsheet ID when prompted. Do the same for `SHEET_NAME` if needed. Never replace `GOOGLE_SERVICE_ACCOUNT` unless the account owner deliberately rotates it.
6. Run `npm run deploy:worker`. This reuses the existing Worker and adds the `REGISTRY` Durable Object binding and `v1-registry` migration. It does **not** migrate the spreadsheet. Confirm no existing application bindings were unintentionally removed.
7. Run `npm run deploy:pages` again. Root `wrangler.jsonc` sets the production **Service binding** `TRACKING_API` to `apss-dropbox-tracking`. Pages Functions forwards `/api/*` over this internal binding. The Worker independently verifies the production Access JWT, issuer, audience, signature, expiration, and email. There is no CORS endpoint and no frontend bearer token. Ensure the actual Pages hostname matches `APP_ORIGIN` and the Access application. An additional custom domain needs its own Access protection if added later.
8. Sign in as the bootstrap administrator. Open Administration → Check connection & data quality. It must show `editorAccess: verified`, correct spreadsheet/tab/GID, and actual populated record totals. `unverified` is not proof of Editor access; resolve Drive API/scope/sharing first.
9. Preview the migration. Review the exact missing headers and number of added grid columns. Only then type `ADD TRACKING COLUMNS` and apply. The approval expires after ten minutes, is bound to the administrator, and is invalidated by header changes. Rerunning against an already migrated sheet is a no-op. No existing header, row, or column is deleted, reordered, or overwritten.
10. Resolve missing/duplicate PENs in the source sheet under district supervision; these records remain counted and visible but cannot be edited by PEN. Provision staff with exact block/UDISE codes as strings. Grant exports only where required. Test one student save and MEO review under each role before district rollout.

Cloudflare Pages is the supported deployment here. GitHub Pages cannot run the included Pages Function; use Pages to keep the browser/API same-origin without adding a cross-origin authentication bridge.

## Student data and concurrency

- All 25 original A:Y fields are read-only in the application. Leading zeros remain strings. `FORMATTED_VALUE` retains the spreadsheet's displayed codes; zeros already lost in source cells cannot be reconstructed automatically. Keep original identifier columns formatted as plain text in the source sheet.
- Header names are trimmed and mapped dynamically; duplicate headers fail closed. Migration additionally verifies each original A:Y position and exact Z:AU tracking positions. Tracking cells are written with `RAW`, preventing formula execution.
- Populated students are counted when Student PEN, Student Name, or Student State Code is present, never from grid capacity or district-only rows. Empty grid rows are ignored. Repeated or missing PENs prevent edits to ambiguous records. Dashboard/register snapshots fetch only 12 dynamically mapped columns; full rows are fetched only for authorized detail reads and selected student exports.
- National ID, mobile, parents' names and State Student Code never leave the backend, including exports. They remain preserved in Google Sheets. No browser local storage, analytics, third-party script CDN, or service worker stores student data. All UI text from the sheet is rendered with `textContent`.
- User, schema, export, and student activity is audited without storing student field values. Scoped access applies equally to reports, dashboard totals, filters, detail reads, and writes.
- App writes are serialized through one district Durable Object. Full row version hashes reject stale edits. An operation journal is stored before a Google write; uncertain outcomes lock that PEN. Administration → Save reconciliation compares actual sheet hashes to the before/after hashes. An unexpected third state requires administrator investigation; the lock is not discarded automatically.
- **Sheets has no compare-and-swap or multi-system transaction.** Restrict direct sheet editing, row insertion/deletion/sorting, and other writers during application use. App serialization cannot prevent a human or external integration changing a row between the last read and write. Schedule source maintenance with the app paused, then refresh clients. Do not claim this is a transactional database.
- District snapshots are cached in the Durable Object for 60 seconds; detail reads and saves use fresh data. Dashboard refresh can show a snapshot up to 60 seconds old. Google reads use REST batchGetByDataFilter, with export rows grouped in batches of 500 to bound request size and quota usage. Load-test the actual populated dataset and concurrent staff traffic before rollout; capacity of 57,081 grid rows is not a tested record capacity claim.
- The in-memory per-identity throttle is a soft limit, reset by object restarts. Add Cloudflare edge rate limiting for `/api/*` for production abuse protection. The single registry queue favors correctness over throughput and needs load testing against district usage.

## Reports

ExcelJS creates a text-formatted workbook, preserving identifier zeros and Unicode text without interpreting cell values as formulas. jsPDF produces compact landscape reports with row/column pagination. PDF is limited to 1,500 rows and the standard font's ASCII text; regional-language data is rejected with a message to use Excel. Long values are abbreviated in PDF; Excel retains full text. Exports are capped at 10,000 selected students; use mandal/school filters for larger datasets. Audit records report authorization and generation, not proof that the user saved the downloaded file.

## API

All routes except the non-sensitive `/api/health` require a verified Access assertion and an enabled application user. Mutations require exact `Origin`, JSON content type, and `X-Requested-With: APSS`.

| Method / Path | Purpose |
|---|---|
| GET `/api/session` | Current user and allowed tracking fields |
| GET `/api/dashboard` | Scoped totals, mandals and school filters |
| GET `/api/students` | Scoped, filtered, paginated register (25/page) |
| GET `/api/students/:pen` | Unambiguous scoped record and version |
| PATCH `/api/students/:pen` | Validate and save editable tracking fields |
| POST `/api/export` | Explicitly authorized report data |
| GET/PUT `/api/users` | Administrator user management |
| GET `/api/setup/check` | Schema, Editor capability, populated counts and PEN quality |
| POST `/api/migration/preview` | Proposed idempotent changes and approval ID |
| POST `/api/migration/apply` | Apply exact reviewed migration |
| GET `/api/audit` | Latest 100 audit events |
| GET `/api/operations` | Unresolved writes |
| POST `/api/operations/reconcile` | Check before/after hashes and safely unlock |

## Recovery and operational responsibilities

Keep spreadsheet version history and an administrator-controlled backup before migration and source maintenance. Use Cloudflare's version rollback for Worker code; a rollback does not reverse Google writes or Durable Object state. Do not remove a Durable Object class migration after it has shipped. Define audit retention, authorized-user review cadence, data retention and incident response with the district owner. No automatic deletion or compliance certification is claimed by this codebase.

Dependency review: jsPDF is updated to 4.2.1 or newer, and unzipper/uuid have patched overrides. npm currently reports five moderate findings in ExcelJS's legacy Node-only archiver/glob dependency chain. The app uses the prebuilt browser writer only; no archive import, filesystem traversal, or Node archiver API is exposed. These findings remain an upstream/tooling maintenance item, not a clean-audit claim. Do not use `npm audit fix --force` to downgrade ExcelJS to an incompatible version.

Reference documentation: [Access JWT validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/), [Sheets batch writes](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchUpdate), [Durable Object storage](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/).
