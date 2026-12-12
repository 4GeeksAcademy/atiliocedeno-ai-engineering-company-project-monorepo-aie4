# Testing strategy / Estrategia de pruebas

## Run the suites

From `services/healthcore-api/`, install the locked Python development dependencies and run pytest:

```bash
uv sync --locked
uv run --locked pytest -q
```

From the repository root, the equivalent pytest command is `uv run --locked --project services/healthcore-api pytest services/healthcore-api/tests -q`.

To measure line coverage from `services/healthcore-api/`, use the locked `pytest-cov` dependency:

```bash
uv run --locked pytest --cov=app.api.routes.auth --cov=app.api.routes.users \
  --cov=app.api.routes.profiles --cov=app.api.routes.suppliers \
  --cov=app.api.routes.incidents --cov-report=term-missing -q
```

Run the TypeScript suite independently from the repository root:

```bash
npm ci
npm test -- --coverage --runInBand
```

## AUTH-088 test plan

`services/healthcore-api/tests/test_auth_routes.py` calls the auth handlers, input models, and session dependency directly. In-memory mocks isolate the repositories. Tests use real signing and hashing helpers, a fixed clock for token boundaries, and inspect scheduled notifications without delivering email.

| Endpoint | Happy path | Boundary | Failure mode |
| --- | --- | --- | --- |
| `POST /auth/login` | Issues an access token with the configured expiry and schedules a notification | Rejects empty or oversized passwords in the input model | Rejects bad credentials and reports unavailable signing configuration |
| `POST /auth/forgot-password` | Issues a reset token and schedules a link | Returns the same message for missing, inactive, or unpersisted accounts | Keeps the generic response and schedules no email when signing is unavailable |
| `POST /auth/reset-password` | Replaces the password hash and invalidates reset tokens | Accepts the minimum permitted password length and rejects shorter input | Rejects expired or reused tokens without a second write |
| `POST /auth/reset-password/validate` | Validates a usable token without consuming it | Rejects the token at its exact expiry | Rejects malformed, wrong-purpose, and previously used tokens |
| `POST /auth/change-password` | Updates the hash and invalidates outstanding reset tokens | Rejects empty current or oversized new passwords | Rejects the wrong current password and reports a deleted account |
| `GET /auth/me` | Returns the active account and its profile | Returns the active account when no profile exists | The session dependency rejects missing, invalid, or expired credentials and deleted or inactive accounts |

`test_auth_accounts.py` adds registration and profile model checks, direct security-helper tests, and integration checks of account permissions and persisted password-reset behavior. The two Backoffice suites exercise supplier and incident business workflows. Jest covers the shared TypeScript utilities and the portal's session helper.

## Verified results

| Suite | Tests passed | Coverage |
| --- | ---: | --- |
| FastAPI (all backend tests) | 95 | Lines per module: auth **100%**, users **81%**, profiles **98%**, suppliers **100%**, incidents **91%** |
| Jest (utilities and session) | 23 | **95.37%** of statements |

The backend line coverage exceeds the documented 70% target for auth/account routes and 60% for each of the two Backoffice modules. Jest reports statement, branch, function, and line coverage separately.

## Previous test inventory

The previous test modules were removed when introducing the AUTH-088 suites. The shared FastAPI fixture file and the manual `src/index_test.ts` demo are outside that inventory.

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
