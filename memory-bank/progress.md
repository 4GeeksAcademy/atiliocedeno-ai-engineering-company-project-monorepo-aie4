# Progress

## Incident registration modal (2026-11-30)

- The Incidents page opens the bilingual registration form from an Add incident button above the summary and list. The sidebar links to the Incidents view, and existing `#incident-create` links open the dialog directly.
- A confirmed save closes the dialog, announces success, refreshes the global summary, and reloads the list with its current filters. Closing keeps the draft when an uncertain save needs to be checked against the list.
- The root `.gitignore` excludes Python `__pycache__/` directories, including under `packages/`.
- Validation passed for 51 portal, 148 API, 2 public website, and 6 Backoffice tests. Both Next.js builds and TypeScript checks passed. Desktop and mobile Chromium checks covered keyboard dismissal, draft retention, the legacy link, and a confirmed save through the production portal and a temporary TinyDB.

## Unified Python setup with uv (2026-11-23)

- Moved the API, authentication, and development dependencies to the backend's pyproject.toml and regenerated uv.lock. Removed the duplicate requirements manifests and updated the startup, administration, seeds, CLI, and test commands.
- Verified a clean sync from the lockfile, bcrypt, administrator creation and login, the health endpoint, CSV analysis and both seeds against temporary data. FastAPI passed 148 tests and the portal passed 50 tests with the locked Python environment.

## Backend installation and administrator setup (2026-11-23)

- A fresh installation reproduced the missing bcrypt backend after libpass 1.9.5.post0 became an alias without extras. The API requirements now name Passlib and bcrypt explicitly. The backend setup guide verifies the hash backend and identifies the seed-only uv lockfile.
- Verified administrator creation and password verification on the incident manager baseline with bcrypt installed, and on the audit branch in a new environment installed from the corrected requirements. The backend suite passed 148 tests in that environment.

## Error handling audit corrections (2026-11-23)

- Added atomic TinyDB snapshots, sanitized input validation and failure responses, and safe Resend diagnostics. Password validation counts UTF-8 bytes. Password resets update the hash and invalidate the link together.
- The portal checks incident outcomes before retrying a PATCH and retains the registration draft when its result is uncertain. It distinguishes session outages, unavailable profiles, failed list reads, and malformed payloads. Account selection and supplier mutations handle delayed responses. Talent notes recover independently from the candidate.
- The incident and supplier seeds, administrator command, and analysis CLI report operational errors on stderr with a nonzero exit. Historical row rejection and reimport semantics remain covered by regression tests.
- Validation: FastAPI 148 passed, portal 50 passed, public website 2 passed, and Backoffice contracts 6 passed. Both Next.js builds and typechecks and git diff --check passed. The full incident journey uses the Next.js route handler, FastAPI TestClient and reopened temporary TinyDB. Local Chrome confirmed password recovery after a 502 using the production portal build and a temporary FastAPI environment.

## Centralized Incident Manager — incident detail drawer (2026-11-23)

- Added a bilingual right-side detail drawer to the existing incident directory, using the already-loaded incident record; no API, seed, summary calculation, or status behavior changed. It presents the full multiline description, ID, status, title, category, origin, clinic, and timestamps.
- Rows and explicit title buttons open details; keyboard activation, Escape, focus containment/restoration, close button, backdrop dismissal, internal scrolling, and full-screen mobile CSS are covered. Status controls remain independent, and closing keeps the current list/filter state.
- Portal tests pass **37/37**, typecheck and production build pass. JSDOM verifies content, keyboard/focus, controls, and mobile CSS contract; no browser visual check was performed.

## Centralized Incident Manager — global summary panel (2026-11-23)

- The authenticated `/api/incidents/summary` aggregates the complete `incidents` TinyDB table (not CSV analysis results) into a global total and catalog-complete counts by status, category, origin, and branch. Backend tests with temporary TinyDB and the real seed verify the empty response, 94 seeded tickets (`open=28`, `in_progress=0`, `resolved=52`, `discarded=14`), and the updated 27/1 status counts after PATCH while total remains 94.
- Completed and mounted the bilingual `IncidentSummary` panel on `/backoffice/incidents`; it requests the same-origin authenticated proxy without list filters, reuses portal catalogue labels, and refreshes after successful creation and status updates. Its isolated error/retry state leaves the directory and form usable.
- JSDOM coverage includes summary metrics, authenticated global request, isolated retry, and refresh following PATCH while a list filter remains active. Current validation: backend **124 passed** (2 existing FastAPI deprecation warnings); portal **33 passed**; `npm run typecheck` and `git diff --check` passed. No browser executable or Playwright/Puppeteer package was available; the requested visual PR screenshots remain unverified/unavailable.
- No commit was made. The existing working tree changes and untracked `tests/incidents.test.cjs` were retained.

## Centralized Incident Manager — phase 3 read endpoints

Authenticated incident list and UUID detail read the seeded TinyDB table. Filters combine status, origin, branch and category. API tests cover empty results, validation errors, missing tickets and exclusion of import metadata.

The private `/backoffice/incidents` page now combines the existing CSV analyzer with a bilingual incident directory. It loads `/api/healthcore/api/incidents`, provides status/origin/branch filters, loading/empty/error states, retry behavior and stale-response protection. JSDOM checks cover 94→28→0→94 filtering, retry with preserved filters, and race protection; backend TinyDB checks pass 15/15 and the portal suite passes 25/25 with a clean typecheck.

## Centralized Incident Manager — incident registration

- Authenticated `POST /api/incidents` validates required fields and catalogues before writing to the same TinyDB table as the list. New incidents receive a generated ID, `open` status and identical UTC creation/update times; field validation returns 400 and unexpected storage failures return a generic 500.
- The private bilingual registration form keeps the CSV analyzer and list available, validates and focuses missing fields, prevents duplicate pending submissions, retains input on failure and refreshes the filtered list after creation. Its success confirmation remains visible if that refresh fails.
- Backend tests pass 109/109 (2 existing FastAPI deprecation warnings), including a seeded temporary database from 94 to 95 records; portal tests pass 29/29 and typecheck passes. Form interaction was tested with JSDOM, not a browser; no browser screenshot was available. No production database or commit was created.

## Centralized Incident Manager — status lifecycle

- Added authenticated `PATCH /api/incidents/{id}/status`, accepting only the status property and validating allowed transitions against the locked TinyDB record. Valid updates change only `status` and UTC `updated_at`; terminal `resolved`/`discarded` states cannot transition further. Invalid transitions identify `status` and do not alter the stored record; missing tickets return 404.
- Added bilingual per-row state selectors and save buttons on `/backoffice/incidents`, with a duplicate-submit guard, localized `Guardando…`/`Saving…` label, rollback to the confirmed state on failure, and an inline retry action. Success updates/filters the visible row and reloads the list with the existing filters.
- Temporary-TinyDB tests cover all valid paths, PATCH/GET/storage parity, preserved fields/timestamps on rejected paths, strict body, authentication and missing tickets. Portal JSDOM tests cover double-click protection, visual rollback, localized retry and filter preservation.
- Validation: full backend suite **122 passed, 2 existing FastAPI deprecation warnings**; portal suite **30 passed**; portal typecheck passed. `git diff --check` still pending final review. No commit made.

## Centralized Incident Manager — phase 2 seed (2026-11-22)

- Added `scripts/seed_incidents.py` to load the real historical CSV into TinyDB. The seed reuses `IncidentRecord`, `transform_incident_record()`, and `TransformedIncident`; no CSV fields are written directly and no original CSV incident ID is stored in `Incident`.
- Each new document contains the generated ticket fields plus `_import_key`, a stable SHA-256 derived from `HC-...` source identity. When the fallback is used, the key uses `title + created_at`; existing keys cause a skip without updating the document.
- Real CSV verification: first run read 100, inserted 94, skipped 0 and rejected 6; second run read 100, inserted 0, skipped 94 and rejected 6. Rejection line numbers were 42, 44, 59, 64, 80 and 86, reported with Pydantic/mapping reasons and no descriptions or patient data.
- First-load totals matched the briefing: status `open=28`, `resolved=52`, `discarded=14`; category `patient_experience=61`, `billing_error=20`, `other=13`; origin `customer=94`. Branch totals were `central=7`, `austin_north=9`, `houston_med_center=4`, `miami_brickell=8`, `orlando_east=4`, `tampa_bay=7`, `atlanta_midtown=12`, `savannah=10`, `london_city=9`, `london_west=9`, `manchester_central=15`.
- Between executions, changing one existing open ticket to `in_progress` and rerunning preserved the change and ticket count. Simulating an interruption after the first insert, closing and reopening TinyDB, rerunning added the remaining tickets and preserved 94 tickets and the first ticket ID.
- Backend validation passed 98 tests with 2 existing FastAPI `on_event` deprecation warnings. No TinyDB production file, endpoint, UI, deployment or commit was created.
- Added regression tests for the real CSV's complete `_import_key` → ticket `id` mapping (94 entries unchanged on reimport) and for a missing `incident_id` (one insert followed by one skip using the `title + created_at` fallback). The shared `IncidentRecord` schema still rejects a missing ID; the seed supplies a validation-only placeholder and removes it from the import identity, without changing the analyzer contract.
- Current backend verification: the seed tests pass 2/2 and the full suite passes 100/100 with the same 2 FastAPI `on_event` deprecation warnings. Tests use TinyDB under pytest's temporary directory; no production database was written.

## Centralized Incident Manager — in-memory model phase (2026-11-16)

- Added a manager `Incident` model with the official category, status, origin, and branch catalogues. It is distinct from the historical CSV `IncidentRecord`; generated entity IDs are separate from the CSV import identity.
- Moved the existing historical-row `IncidentRecord` validator into `packages/shared/incident_record.py` and kept its old schema import path as a re-export, preserving the analyzer contract. Added an in-memory converter with explicit category/status/clinic-to-branch mappings; historical rows use `origin="customer"` and date-derived midnight UTC timestamps.
- Verified the real `HC-000001` row (`2024-01-13`, `US-TX-02`, `ADMINISTRATIVE`, `CLOSED`) transforms to `other`, `austin_north`, `resolved`, and `customer`; the model received a generated ID and the CSV ID stayed in `source_incident_id`. A real `BILLING` row mapped to `billing_error`; an unknown category raised `invalid_category_mapping`.
- Historical row validation remained at 100 total / 94 valid / 6 invalid. Targeted transformation, analyzer, and incident API tests passed 64/64. Two existing FastAPI `on_event` deprecation warnings were emitted. Pytest and Starlette's `httpx2` TestClient dependency were installed only into the local service virtualenv; no dependency manifest or lockfile changed. Python compileall, editor diagnostics, and `git diff --check` passed.
- This phase is in-memory only: no TinyDB writes, seed script, endpoints, or UI were added. No commit was made. Browser or persistence behavior was not part of this verification.

### Phase 1 complete-row and clean-environment verification (2026-11-22)

- Processed the real 100-row CSV through `IncidentRecord` and `transform_incident_record()`: 100 read, 6 validation failures, 94 valid, 94 transformed, and 0 conversion failures.
- Manager status counts were `open=28`, `resolved=52`, `discarded=14`, matching the briefing's historical CSV state distribution.
- Manager category counts were `patient_experience=61`, `billing_error=20`, and `other=13`. The briefing's raw category distribution was `APPOINTMENT=30`, `BILLING=20`, `CLINICAL_CARE=14`, `ACCESSIBILITY=17`, and `ADMINISTRATIVE=13`; the 61 patient-experience rows result from combining the first, third, and fourth categories.
- Manager branch counts for the 94 valid rows were `central=7`, `austin_north=9`, `houston_med_center=4`, `miami_brickell=8`, `orlando_east=4`, `tampa_bay=7`, `atlanta_midtown=12`, `savannah=10`, `london_city=9`, `london_west=9`, and `manchester_central=15`.
- `httpx2` was installed manually only in the original local virtualenv because FastAPI/Starlette at that time required the newer TestClient package while the environment omitted the declared `httpx` dependency. It is not declared in `requirements.txt`, `requirements-dev.txt`, or `pyproject.toml`, and no dependency manifest was changed.
- A separate temporary venv installed exactly `requirements-dev.txt` (`pytest`, `httpx`, and the runtime requirements): the full backend suite passed as `98 passed, 3 warnings in 6.28s`. One clean-environment warning says Starlette deprecates the classic `httpx` TestClient path and recommends `httpx2`; the two existing FastAPI `on_event` warnings remain.

> **Current snapshot — 2026-11-16:** The protected Next.js Backoffice now includes `/backoffice/suppliers`, a bilingual supplier directory with country/category API filters. `npm run typecheck` and `npm run build` pass (22 routes). `npm test` remains 11/15 with the same three pre-existing auth test harness resolution failures and proxy-language mock failure. The API's seeded supplier list/filter contracts and Next proxy/protected route were checked over HTTP with a temporary database/session; no browser automation was available, so no visual interaction or screenshot is claimed. No commit or deployment was performed.

## Supplier directory create-form UX follow-up

- Reordered `/backoffice/suppliers` so the directory and filters are primary; the create form is closed by default and opens from an Add supplier button beside the directory heading. Cancel clears and closes the draft; server/client failures leave the form open and preserve entered values; success closes the form, announces the result in the directory, reloads records, and preserves active filters.
- Corrected explicit form label/control associations and inline required markers. Currency remains read-only, derives from country, and shows “Se completa al elegir el país” (localized English equivalent before selection). Categories now occupy a full responsive row, use clickable labels, and wrap long localized text; the category position prevents an empty Status grid gap.
- Supplier component tests pass 9/9, including open/cancel, required validation, country/currency, associations, successful save/refresh/filter preservation, existing rate edits, and status toggles. `npm run typecheck`, `npm run build` (22 routes), and `git diff --check` pass. Full frontend suite remains 20/24: the same three auth test-harness module-resolution failures and one proxy-language mock failure.
- HTTP request to `/backoffice/suppliers` on the running local frontend returned 307, consistent with the protected route redirect. No authenticated browser session or browser automation was available; visual desktop/mobile and post-login interaction review remains pending. No commit or push was performed.

## Supplier directory in Backoffice (2026-11-16)

- Added a predictive supplier-name filter to the directory, combined with the existing country/category filters. Name suggestions come from the currently loaded supplier list; matching is local and case-insensitive. The seven existing directory tests, a targeted component check, and frontend typecheck passed; browser behavior was not verified.
- Added `/backoffice/suppliers` to the canonical `uis/talent-pipeline-tracker` app and linked it from the existing Backoffice navigation. The view is protected by the existing `/backoffice/:path*` proxy rule, uses the same-origin `/api/healthcore` proxy and session token, and follows the shared ES/EN language context.
- The read-only table displays supplier name, country, categories, monthly rate/currency, compliance agreement, and a visible localized active/suspended status badge. Country and category filters can be combined and cleared without a full page reload; loading, error/retry, and empty-result states are distinct. No create/update/delete actions were added.
- Seeded a temporary TinyDB with 15 suppliers and verified the API responses: unfiltered list 15 including suspended Healthstream LMS; UK + `medical_supplies` returns NHS Supply Chain and Nuffield Health Supplies; UK + `training_platforms` returns an empty list. Also verified the Next same-origin proxy returns the two expected filtered suppliers and that a temporary authenticated session passes protection for the new route.
- Frontend verification on 2026-11-16: `npm run typecheck` passed; `npm run build` passed and included `/backoffice/suppliers` among 22 routes. `npm test` passed 11/15; four existing failures remain: three auth tests cannot resolve `../../components/brand-logo` from the test harness, and the proxy-language test accesses missing mocked `headers`. No test failures were introduced or fixed here. `git diff --check` passed.
- No browser executable or Playwright/Puppeteer/Selenium package was available, so the UI was not visually exercised and no screenshot was produced. HTTP checks are not a substitute for browser verification. No commit or push was performed. The pre-existing uncommitted supplier rate/status API edits were preserved.

## Frontend consolidation in progress (2026-11-05)

- Canonical frontend is `uis/talent-pipeline-tracker/`. Native routes now cover the public bilingual pages, authenticated `/backoffice`, and `/domain-lab`; FastAPI remains responsible for incident processing/export.
- Retired root/website/public static landing pages, the unbundled `src/index_test.html`, the static Backoffice entry, and the standalone website server. Kept legacy Next redirects for historical HTML URLs.
- Removed the root `serve:historical` command and updated architecture, root/app/API READMEs and frontend boundary guidance.
- The legacy static Backoffice tests were replaced with five source-contract checks for the native route, same-origin API/token contract, safe aggregate handling, export semantics, and proxy protection. `uis/backoffice/incidents.js` and `style.css` remain unreferenced legacy files; retain pending an explicit cleanup decision because `incidents.js` was already dirty before this migration. Backoffice `npm test` passes 5/5.
- Tracker `npm test` currently passes 11/15. Three auth component tests cannot resolve `app/components/brand-logo.tsx` via the test harness's `../../components/brand-logo` path; the proxy language test fails because its mocked result has no `headers`. These failures are recorded, not claimed as migration regressions or fixed. `npm run typecheck` and `npm run build` pass; build generated 21 routes including `/backoffice`, `/domain-lab`, and the HealthCore proxy.
- Runtime HTTP/protection checks and backend tests were not rerun. Do not treat source-contract checks as a substitute for runtime authenticated/anonymous route verification.
- External or academic hosting consumers were not verifiable from local repository references. No change to FastAPI incident logic or dataset was made.

## Current repository and HealthCore status (2026-11-02)

- HealthCore public-site consolidation follow-up: the four existing Next routes (`/`, `/en`, `/care-request`, `/en/care-request`) are the current route implementation; retained static HTML in `uis/website/` and the root `npm run serve:website` are compatibility/comparison copies, not deleted. The four historical `.html` redirects remain. Navigation is aligned with the static landing reference; English document language is synchronized from the pathname after hydration. Browser visual/responsive equivalence is not claimed where no browser run is available.

- Branch: `feature/healthcore-incidents-analysis`; starting baseline was `3f750ea`. The working tree contains pre-existing normalization edits plus follow-up corrections; no commit, push, merge, rebase, or deployment was performed.
- Compatibility alias `incidents-healthcore.csv` has been restored as a relative symlink to the sole canonical dataset `scripts/incidents-healthcore.csv`. Both legacy and canonical analyzer CLI paths were rerun successfully with identical aggregate JSON. Dataset SHA-256 remains `b13555a640f986cd7e1435e3f96f517406e08595753058a4fb16df731d504740`; no rows were printed.
- Freshly rerun: backoffice 5/5 tests and `node --check incidents.js`; tracker 5/5 tests, `tsc --noEmit`, and Next production build (18 routes). Build still warns about multiple lockfiles/workspace root. The tracker test harness now uses Next's installed SWC transform; this avoids new dependencies but couples the test to a Next internal module.
- Backend pytest could not be rerun: the selected `.venv` interpreter has no `pytest` module. The 76-pass result below is the 2026-10-31 historical run, not current verification. No package was installed during this follow-up.
- Root Spanish/English landing CTAs target the matching forms under `uis/website`; those target files exist, and this is the intended route when serving the repository root as document root. Browser click/submission behavior and standalone-host behavior were not browser-tested. No browser automation/runtime was available.
- `src/index_test.html` points to `../dist/index_test.js`, but that output is absent and no panel build configuration was found. The panel remains not runnable from this checkout alone and its browser runtime is unverified.
- Documentation now explains that one API process allows only the configured `HEALTHCORE_FRONTEND_URL` origin; no CORS middleware behavior was changed. TinyDB is local and single-process; dataset provenance remains unconfirmed; retention/purge and production/regulatory review are outstanding. Do not use with real patient data.
- `git diff --check` passed. The protected `CONTEXT.md` and `AGENTS.md` were not edited. See `AUDIT.md` for the dated follow-up and historical distinctions.

### Prior validation evidence (historical — 2026-10-31)

Backend **76 passed** with two FastAPI deprecation warnings; backoffice **5 passed** and syntax check passed; Next typecheck and production build passed (18 routes, with multiple-lockfile warning). At that point tracker Node tests failed 5/5 at harness setup due to removed TypeScript 7 APIs; that harness was corrected and rerun successfully on 2026-11-02. Earlier public route checks are not evidence of current browser interactions.

The current API/service details and limitations are in [`techContext.md`](./techContext.md) and [`services/healthcore-api/README.md`](../services/healthcore-api/README.md).

## Current milestone: AI-driven Engineering

The canonical source of business context for agents is [`CONTEXT.md`](../CONTEXT.md). [`CONTEXT.es.md`](../CONTEXT.es.md) is retained as the Spanish version/source and must remain synchronized.

## Current status

### Agent infrastructure

| Component | Status | Current situation |
|---|---|---|
| `memory-bank/` | ✅ Complete | Exists and contains `projectbrief.md`, `techContext.md`, `progress.md`, and `AUDIT.md`. |
| `AGENTS.md` | ✅ Verified | Root guide exists and documents session-start reading order, the pre-commit workflow, protected files, scope rules, Memory Bank responsibilities, and no automatic commits. |
| `.agents/rules/` | ✅ Complete | `frontend-boundaries.md` and `context-and-memory.md` exist with frontend boundaries and context/memory rules. |
| `.agents/skills/<skill>/SKILL.md` | ✅ Complete | `.agents/skills/delivery-check/SKILL.md` exists with the review, validation, and delivery procedure. |
| `agents/` | 🟡 Partial | The template structure and documentation exist, but no HealthCore agent has been implemented. |
| `skills/` | 🟡 Partial | `skills/_template/SKILL.md` and example skills (`code-review`, `data-analysis`, `research`) exist, but a milestone-specific skill has not been verified. |
| `mcps/` | 🟡 Partial | Base documentation exists, without a custom MCP server implemented. |

### Application

#### `/uis/website`

- ✅ **Verified**.
- The public website now exists under `/uis/website` with its own README, bilingual landing pages, bilingual care-request forms, stylesheet, and validation script.
- The `/` entry point is `uis/website/index.html` when the application is served as the website root.
- The implementation intentionally reuses the Milestone 1 content and visual identity from the root files without adding a backend API or patient-data persistence.
- Local verification with `python3 -m http.server 4173 --directory uis/website` returned HTTP 200 for `/`, `index.en.html`, and `aplication.html`; the root content check passed.

#### `/uis/backoffice`

- ✅ **Verified initial entry view**.
- The application now has a dedicated static HealthCore Digital operations overview at `/uis/backoffice/index.html`, with its own responsive layout, internal navigation, company metrics, operational priorities, and HIPAA/UK GDPR context.
- The view intentionally contains no backend, API, authentication, persistence, or patient data. Talent Pipeline Tracker remains a separate application under `/uis/talent-pipeline-tracker` and was not merged into or duplicated within this entry view.
- The backoffice has no hardcoded cross-navigation to the tracker; the two applications remain independently deployable.
- Local verification with `python3 -m http.server 4174 --directory uis/backoffice` returned HTTP 200 for `/`; HealthCore Digital and business-metric content checks passed.

#### `/services`

- 🟡 **HealthCore API implementation in progress** under `/services/healthcore-api`; an incident CSV analysis prototype has been added on `feature/healthcore-incidents-analysis`.
- FastAPI routes use a layered service/repository design with TinyDB persistence for users and profiles, bcrypt password hashes, JWT authentication, and owner/admin access checks.
- Registration can include an optional `name`/`phone`/`address` profile; `/auth/me` and `/profiles/me` expose current-user operations.
- Registration and successful login now schedule best-effort Resend email notifications, configured with `RESEND_API_KEY` and `RESEND_FROM_EMAIL`.
- El portal comprueba la validez de los enlaces de recuperación antes de mostrar el formulario; la API ofrece `POST /auth/reset-password/validate` sin consumir el token y rechaza enlaces caducados o ya utilizados.
- Verificación puntual: el endpoint devuelve 200 repetidamente para un token vigente y 400 para tokens caducados, malformados o consumidos; el typecheck del portal terminó correctamente.
- Authentication smoke checks passed for registration, login, current-user/profile reads and updates, missing/malformed/expired-token 401s, cross-owner 403, and user/profile cascade deletion. This is not a permanent automated test suite.
- The five additional sensitive endpoints mentioned in the task were not present in the route inventory; do not invent APIs solely to secure them.
- The previous application directly consumes the 4Geeks external practice API through `NEXT_PUBLIC_API_URL`.
- Incident Analysis completed against the official briefing supplied by the user: nine-column CSV, Pydantic v2, shared streaming engine, readable CLI and aggregate export, authenticated API and static backoffice integration. See the 2026-10-31 audit below.
- Required routes are `POST /api/incidents/analyze` and `GET /api/incidents/results/export`. Only the latest aggregate per account is persisted in TinyDB; no raw uploads or patient values are retained in results.
- The feature-only Render blueprint and hosted URL defaults were removed. No deployment was performed.
- FastAPI, backups, observability, and monitoring are not marked as deliverables for this milestone unless the official brief explicitly requires them.

## `CONTEXT.md` status

- ✅ `CONTEXT.md` contains the actual HealthCore brief and substantially matches `CONTEXT.es.md`.
- ✅ Includes the main company data, departments, problems, needs, and HIPAA/UK GDPR constraints.
- 🟡 `CONTEXT.es.md` is retained as the Spanish version/source; both files must remain synchronized if the brief is updated.

## Branches and reusable code

- `feature/agent-memory-bank`: working branch for this documentation.
- `feature/talent-tracker`: merged into the current branch; the previous Talent Pipeline Tracker remains under `/uis/talent-pipeline-tracker`.
- `feature/domain-models`: identified remote branch; its relationship to the current milestone has not been verified.
- Milestone 1, the Talent Pipeline Tracker, and the Milestone 4 static applications are separate deliverables; the tracker is preserved without being treated as the backoffice entry view.

## Current gaps

- The specific `.agents/` infrastructure has been created; root `AGENTS.md` exists in the working tree and should be maintained as a curated project guide. No `uis/AGENTS.md` exists in the current tree, and no historical Git entry for that path was found.
- The static applications have no package-local development, typecheck, build, lint, or test scripts.
- The root `package.json` intentionally has no application scripts because the current website and backoffice are static applications without package-level build tooling.
- `packages/shared` contains only `Id` and `BaseEntity`; tracker types are still defined locally.
- The previous application depends on an external practice API rather than a HealthCore-owned service.
- No test suite or lint configuration has been verified for the target structure.

## Validations

| Validation | Status | Notes |
|---|---|---|
| `CONTEXT.md` against `CONTEXT.es.md` | ✅ Complete | Both contain the actual HealthCore brief; `CONTEXT.md` is the canonical source for agents and `CONTEXT.es.md` is the Spanish version/source. |
| Memory Bank | ✅ Complete | All four documents exist and were reorganized according to their responsibilities. |
| Root `AGENTS.md` | ✅ Verified | Exists in the working tree and satisfies the session-start, pre-commit, protected-file, scope, and no-automatic-commit requirements. |
| `.agents/rules/` | ✅ Complete | Frontend boundary and context/memory rules created. |
| `.agents/skills/<skill>/SKILL.md` | ✅ Complete | `delivery-check` skill created. |
| `/uis/website` | ✅ Verified | Static bilingual public website served successfully at `/`, with English and care-request routes also returning HTTP 200. |
| `/uis/backoffice` | ✅ Verified | Dedicated static internal entry view served successfully at `/`, with visible HealthCore Digital branding and business metrics. |
| `/uis/talent-pipeline-tracker` | ✅ Verified | Preserved previous milestone application; package-local typecheck and production build completed successfully after the merge. |
| `/services` | ✅ Compliant | Implementing a backend service is not required in this milestone; any existing backend must be located there. |
| TypeScript | ➖ Not configured | No root or package-local TypeScript check applies to the current static website and backoffice applications. |
| Build | ➖ Not configured | No root or package-local build command applies to the current static website and backoffice applications. |
| Lint | ❓ Not verified | No lint configuration applicable to the target areas was found. |
| Tests | ❓ Not verified | No milestone test suite was found. |
| External API | 🟡 Partial | The tracker references `https://playground.4geeks.com/tracker/api/v1`; real-time integration was not tested in this update. |

## Prioritized next steps

1. Decide separately whether future internal workflows should integrate with `/uis/backoffice`; do not duplicate the preserved Talent Pipeline Tracker application without an explicit architectural decision.
2. Add application-specific lint, test, or build tooling only if a future milestone requires it.

## Incident Analysis delivery — 2026-10-31

- Branch: `feature/healthcore-incidents-analysis`, HEAD `224ee8d`. The already-prepared merge of `origin/main` (`666e17a`) remains pending and untouched; no new merge, commit, push, rebase or deployment was performed.
- Baseline: 10 failing and 4 passing historical tests, due to the old prototype API/CLI/test contract. Corrected consumers and expanded validation rather than replacing the existing engine.
- Source briefing was supplied directly by the user because the documented file path was absent. The explicit 100-record acceptance table governs over the introductory 1,000-row statement.
- At the time of the original incident-analysis delivery, a root relative symlink enabled a compatibility command without copying rows. It was removed in the 2026-10-31 structural follow-up above. Dataset `scripts/incidents-healthcore.csv` retains SHA-256 `b13555a640f986cd7e1435e3f96f517406e08595753058a4fb16df731d504740`; synthetic provenance has not been confirmed, and no raw dataset changes were staged.
- Acceptance: 100 total / 94 valid / 6 invalid; categories 30/20/14/17/13; states 28/52/14; countries 61/33; satisfaction distribution 3/5/12/23/9, 52 scored closed cases, average 3.58. All required invalid-reason counts equal 1.
- QA: 59 Python tests passed, 5 frontend tests passed, zero failed/skipped. Python compilation and JS syntax checks passed. A 100,000-row synthetic streaming case passed. Tests cover independent simultaneous errors, privacy sentinels, export parity, missing uploads, internal errors and user/account-incarnation isolation.
- Real browser verification passed: local JWT upload, rendering, invalid warning, navigation and GET download. The download matches CLI CSV byte for byte. 390px viewport has no horizontal overflow. Screenshots were saved outside the repository as review evidence.
- Prior functionality: auth/profile/reset regression test passed; Talent Pipeline Tracker typecheck and production build passed. Previous domain models, public website, tracker source, environment files and root lockfiles remain unchanged.
- Limitations: TinyDB single-process persistence without aggregate TTL/purge; multipart may spool uploads temporarily before the analysis size check; duplicate detection uses O(n) hash memory. Existing FastAPI/TestClient deprecations and Next.js workspace-root warnings remain. No regulatory certification or production readiness claim.

## Frontend consolidation — 2026-11-05 (pending review, no commit)

- Started from clean `24c5306`, synchronized with the feature branch on origin.
- LanguageProvider is the sole client document-language owner; removed the competing DocumentLanguage component. Nested Spanish Tracker routes now select Spanish explicitly.
- Next Turbopack and output tracing use the explicit monorepo root; build and start no longer emit workspace-root/lockfile warnings. No lockfiles or dependencies changed.
- Missing/blank Tracker API configuration fails before requests, with localized errors. Existing methods, payloads and endpoint paths are preserved; no external API operations performed.
- Active/historical ownership and local API configuration documented in the frontend README. Historical HTML/static server remain intact. Care JSON-LD URLs now refer to the active routes.
- Validation: 10 frontend tests passed, typecheck/build passed, four public routes returned 200 with ES/EN HTML languages, four historical URLs returned 308 to canonical routes. Backend unchanged; its suite was not rerun in this frontend-only phase.


## Historical frontend inventory — 2026-11-05 (phase 3, uncommitted)

- Published existing phase-2 commit `9c9f121c330ec5ae6787d85b3075ae8b322c9ec9`; GitHub branch and local HEAD match. No merge to main.
- Inventory and byte comparisons recorded in `docs/FRONTEND_HISTORY_INVENTORY.md`. Only documentation changed; no historical files removed/moved, no functional code or protected data changed.
- Corrected current references to deleted CONTEXT.es.md in projectbrief/techContext, the root script description and the inaccurate claim that root landing pages load validation.js.
- HTTP checks confirmed active Next routes/redirects and retained static-server pages/assets. Static `/login` and `/talents` are unsupported and now documented.
- Tests/typecheck/build not repeated: documentation-only changes. Cleanup proposal requires explicit approval; no phase-3 commit/push.


## Principal frontend entry point correction

- Root `serve:website` now starts Next.js locally on 4173; `serve:historical` preserves the independent HTML server on configurable port 4187. Root dev/build/start delegate to Next. No production navigation URL is hardcoded.
- Browser verification: clicked Ingresar from the Spanish landing on 4173; Next login rendered at `/login`. Application READMEs explain commands and backend origin configuration; institutional root README and protected agent files untouched.

## Milestone 09 — Requirements and pending decision

- The official [HealthCore supplier-directory briefing](https://github.com/4GeeksAcademy/ai-engineering-syllabus/blob/main/content/contexts/supplier-directory/healthcore-BRIEFING.es.md) requires that suppliers be suspended rather than deleted, preserving supplier history for regulatory audits.
- **Decision pending:** the general assignment requests a `DELETE` operation, which conflicts with HealthCore's domain requirement to retain supplier records. Resolve the API/UI contract before implementation; do not claim deletion or supplier-directory behavior is implemented in the current repository based on this briefing alone.

## Public website and private portal split — 2026-11-16

- Extracted the bilingual landing and demo care request into the standalone Next.js app in `uis/website`. The existing Next.js app serves the staff portal, including the supplier directory and dedicated incident analysis route.
- Verified the two production builds, TypeScript checks, 30 frontend/Backoffice tests and 93 FastAPI tests.
- Browser checks used an isolated FastAPI database and synthetic accounts/CSV. Verified public links in both languages, sign-in return navigation, expired sessions, supplier access, CSV analysis/export, mobile navigation, dashboard language switching and profile phone errors. Tracker list/detail used a local upstream fixture. The external Tracker service was not modified or validated.
