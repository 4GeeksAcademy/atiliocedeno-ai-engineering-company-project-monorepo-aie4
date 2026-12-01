# Testing strategy / Estrategia de pruebas

## Purpose and scope

This document is the working plan and execution record for replacing the repository's existing automated test modules with a new pytest/Jest suite. The existing suites are **not** being treated as the desired final coverage. Before removal, this plan captures the inventory and the baseline must be run and recorded below. Replacement tests must not start until the legacy automated test files have been removed.

The goals are to test the FastAPI authentication/account flows and the two Backoffice API route groups independently, and to use Jest for TypeScript utilities and the portal's auth/session helper. This suite complements, but does not claim to replace, browser-level visual or end-to-end testing.

## Commands and project selection

The Python project is located at `services/healthcore-api/`; the repository root has no `pyproject.toml`. The reproducible current invocation from the repository root is therefore:

```bash
uv run --locked --project services/healthcore-api pytest services/healthcore-api/tests -q
```

Coverage should be run only after `pytest-cov` is declared in the backend development dependencies and `uv.lock` is updated. Use the explicit per-module command below (and keep the lock synchronized):

```bash
uv run --locked --project services/healthcore-api pytest services/healthcore-api/tests \
  --cov=app.api.routes.auth --cov=app.api.routes.users --cov=app.api.routes.profiles \
  --cov=app.api.routes.suppliers --cov=app.api.routes.incidents \
  --cov-report=term-missing --cov-branch
```

The stated thresholds are **auth/account routes >=70%**, **suppliers >=60%**, and **incidents >=60%**, measured separately for each module (not as one combined percentage). Branch coverage will be reported when available, but these percentages are line coverage targets unless a separate branch threshold is explicitly configured. Keep `--locked`; resolve the root `uv run pytest` requirement by adding and verifying appropriate root/workspace configuration only if that is specifically approved. Do not claim bare root `uv run pytest` works while the root lacks a Python project.

Jest is declared in the root package manifest. The root Jest config/script and source coverage collection are implemented; the TS transform is verified with Jest 30 / ts-jest 29. Use:

```bash
npm test -- --runInBand
npm test -- --coverage --runInBand
```

Use Node for pure `src/utils` tests and mocked browser globals for session behavior. Do not edit pre-existing local changes in root `package.json` or `package-lock.json` without preserving and reviewing their diff.

## Existing automated test inventory to remove after baseline

Inventory from the current workspace at implementation start; re-check immediately before deletion:

| Area | Existing automated module |
| --- | --- |
| FastAPI | `services/healthcore-api/tests/test_incident_analysis.py` |
| FastAPI | `services/healthcore-api/tests/test_incident_api.py` |
| FastAPI | `services/healthcore-api/tests/test_incident_seed.py` |
| FastAPI | `services/healthcore-api/tests/test_incident_transform.py` |
| FastAPI | `services/healthcore-api/tests/test_profile_flow.py` |
| FastAPI | `services/healthcore-api/tests/test_supplier_auth.py` |
| FastAPI | `services/healthcore-api/tests/test_token_purpose.py` |
| Website | `uis/website/tests/care.test.cjs` |
| Legacy Backoffice contract | `uis/backoffice/tests/incidents.test.cjs` |
| Tracker | `uis/talent-pipeline-tracker/tests/auth.test.cjs` |
| Tracker | `uis/talent-pipeline-tracker/tests/consolidation.test.cjs` |
| Tracker | `uis/talent-pipeline-tracker/tests/incidents.test.cjs` |
| Tracker | `uis/talent-pipeline-tracker/tests/suppliers.test.cjs` |

`services/healthcore-api/tests/conftest.py` is shared pytest fixture/configuration, not a test module; retain it or replace its functionality with equivalent fixtures. `src/index_test.ts` is a manual demo/UI entry, not an automated test; do not delete it as part of test cleanup.

## Coverage mapping and planned replacement

### FastAPI auth and account flows (target >=70% per route module)

- `POST /auth/login`: valid login, wrong password, unknown/inactive account, schema bounds/extra fields, malformed authorization tokens, and safe response body.
- `POST /auth/forgot-password`: same public response for existing/missing accounts, best-effort delivery/configuration behavior, and no account enumeration.
- `POST /auth/reset-password/validate` and `/reset-password`: malformed/expired/wrong-purpose tokens, validation does not consume, newer token invalidates earlier token, successful one-time use, repeat use rejected, and no password/hash/token leakage.
- `POST /auth/change-password`: wrong current password, valid change, password bounds, reset-token invalidation, and missing/deleted user.
- `GET /auth/me`, user and profile routes: absent/malformed/expired token, missing/deleted/inactive account, owner versus other user, admin-only list/role changes, profile creation/update/deletion, duplicate profile, and prevention of role/status escalation.
- Direct security helpers: password hash differs from plaintext and verifies correct/incorrect input; access/reset JWT creation and decoding, expiry/signature/purpose/required claims, and missing-secret behavior. Use a controlled clock for token boundaries.
- Registration `POST /users`: email normalization/duplicate conflict, invalid email, password boundaries, optional profile/phone validation, prohibited extra fields, and no hash exposure.

### Supplier API (target >=60% for `app.api.routes.suppliers`)

- Authenticated list/create/read/update and country/category filters; unauthorized access; persistence and field preservation on partial updates.
- Schema boundaries: whitespace name, empty/unknown category, invalid country/status/email/date, impossible date, country/currency mismatch, rate <=0, bool, NaN, infinity, and extra fields.
- Verify actual response contracts rather than inventing stricter ones: invalid country filter is a validation error; an unknown category may return no matches. Session is required, but the router does not specifically require an admin role.

### Incident API (target >=60% for `app.api.routes.incidents`)

- Authenticated create/list/detail/summary/status/export/analyze; missing/malformed auth; owner/account-incarnation isolation; valid and missing UUIDs; filters and invalid query values.
- JSON/body boundaries: corrupt/non-object bodies, extra keys and title length/whitespace. Pin current behavior (including ignored extras, if that remains the contract) rather than assuming rejection.
- Lifecycle: permitted/forbidden transitions, terminal states, rejected request does not mutate status/timestamps, persistence and safe handling of store errors.
- Multipart analysis: absent/wrong field, empty/invalid extension, case variation, malformed CSV/encoding, size at/below/above limit, streaming size guard when metadata is absent, file close on success/failure, and failed upload retains previous successful aggregate.
- Privacy sentinels absent from API body, export, database values and logs; export content-disposition/no-store headers and sanitized storage failure.

### Jest: TypeScript utilities and portal session

- Exercise exports from `src/utils/collections.ts`, `search.ts`, `transformations.ts`, and `validations.ts`: normal, empty, missing, boundary, invalid input, stable/tie ordering and non-mutation behavior where relevant.
- Date-focused cases use a fixed clock and cover leap/calendar boundaries and empty collections. Include a regression case for numeric-looking claim IDs because `binarySearchClaimById` may compare lexicographically while `sortClaimsById` uses numeric-aware ordering; report any discrepancy without changing production behavior unless authorized.
- Cover `uis/talent-pipeline-tracker/app/auth/session.ts`: server-side rendering without `window`, storage failures, cookie encoding/HTTPS/expiry/cleanup, missing and empty token semantics, request method/headers/body/signal, 204 and invalid JSON, HTTP and network/abort errors, localized safe messages, and unsafe external/open-redirect destinations.
- Declare `collectCoverageFrom` explicitly so test files are excluded and coverage is not inflated by omitting intended source files. Keep pure utility tests in Node; use jsdom only for document/localStorage/cookie behavior.

## Coverage lost when legacy tests are removed

Removing the 13 modules removes existing checks for Website care-request UI, Tracker auth/component flows, Tracker incident and supplier UI, legacy Backoffice source contracts, and backend incident CSV analysis/seed/transformation. Replacement coverage must be mapped explicitly. This task prioritizes auth/account, supplier/incident APIs, utilities and session handling; website/Tracker UI scenarios that are not rewritten are an explicit reduction in automated UI coverage, not a complete replacement. No browser visual/E2E coverage is claimed.

## Baseline before deletion

Run the currently available backend and frontend suites before removing their test modules. Record actual command, date, pass/fail counts and salient failures here. Historical results in other project documentation are not a current baseline.

| Suite | Baseline command | Result |
| --- | --- | --- |
| FastAPI | `uv run --locked --project services/healthcore-api pytest services/healthcore-api/tests -q` | Not runnable: `uv` is not installed. Fallback `pytest services/healthcore-api/tests -q` failed collection for all 7 modules because system Python lacks `pydantic`, `fastapi` and `jwt`; no test cases executed. |
| Website | `npm --prefix uis/website test` | Failed at module loading: cannot resolve `next/dist/build/swc`; 0 test cases executed (Node 24.22.2). |
| Tracker | `npm --prefix uis/talent-pipeline-tracker test` | Failed at module loading for all 4 modules: cannot resolve `next/dist/build/swc`; 0 test cases executed (Node 24.22.2). |
| Legacy Backoffice | `npm --prefix uis/backoffice test` | Passed 6/6 (Node 24.22.2). |

Baseline captured 2026-12-01 before deleting legacy test modules. No dependency installation or lockfile change was performed for the baseline. Results are limited by missing Python and app-local Node dependencies; they are not claims that the backend or Next suites pass/fail individual assertions.

## New-suite results

Fill only with measured results after the replacement suites exist. No coverage percentage is claimed until `pytest-cov` and Jest coverage are run against the configured source set.

| Suite | Result | Coverage |
| --- | --- | --- |
| FastAPI auth/account | 65 tests passed (full backend suite); awaiting per-module coverage measurement | Pending; target >=70% |
| Suppliers API | Included in 65 passing tests | Pending; target >=60% |
| Incidents API | Included in 65 passing tests | Pending; target >=60% |
| FastAPI auth/account | 67 tests passed; auth 91%, users 75%, profiles 99% line coverage | Target >=70% met for each route module |
| Suppliers API | 67 tests passed; suppliers 100% line coverage | Target >=60% met |
| Incidents API | 67 tests passed; incidents 91% line coverage | Target >=60% met |
Backend check executed with system `pytest` after installing the backend project dependencies and `pytest-cov` in the local Python environment: `pytest services/healthcore-api/tests -q` → 65 passed. This install was local to the current Python environment; it did not add `pytest-cov` to `pyproject.toml` or create/update a lockfile. Backend module coverage remains unmeasured and the documented `uv --locked` invocation remains unavailable until the project adds a tracked lockfile/dependency declaration and `uv` is available.
Backend check executed with system `pytest` after installing the backend project dependencies and `pytest-cov` in the local Python environment: `pytest services/healthcore-api/tests -q --cov=app.api.routes.auth --cov=app.api.routes.users --cov=app.api.routes.profiles --cov=app.api.routes.suppliers --cov=app.api.routes.incidents --cov-report=term-missing --cov-branch` → 67 passed. Measured line coverage: auth 91%, users 75%, profiles 99%, suppliers 100%, incidents 91%; all documented thresholds are met. The install was local to the current Python environment; it did not add `pytest-cov` to `pyproject.toml` or create/update a lockfile. The documented `uv --locked` invocation remains unavailable until the project adds a tracked lockfile/dependency declaration and `uv` is available.
| Jest utilities/session | 2 suites, 23 tests passed | 95.37% statements overall; utilities 95.75%, session 94.2% |

Backend check executed with system `pytest` after installing the backend project dependencies and `pytest-cov` into the environment: `pytest services/healthcore-api/tests -q` → 65 passed. This install was local to the current Python environment; it did not add `pytest-cov` to `pyproject.toml` or create/update a lockfile. Backend module coverage remains unmeasured and the documented `uv --locked` invocation remains unavailable until the project adds a tracked lockfile/dependency declaration and `uv` is available.
