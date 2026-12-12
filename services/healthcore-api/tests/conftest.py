"""Keep test accounts and secrets out of the developer's database."""
import os
import sys
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

_TEST_DIR = tempfile.TemporaryDirectory(prefix="healthcore-tests-")
os.environ["HEALTHCORE_DB_PATH"] = str(Path(_TEST_DIR.name) / "test.json")
os.environ["HEALTHCORE_JWT_SECRET"] = "isolated-test-secret-not-for-use-outside-tests"
os.environ["PYTHON_DOTENV_DISABLED"] = "1"
for key in (
    "DATABASE_URL", "RESEND_API_KEY", "RESEND_FROM_EMAIL",
    "HEALTHCORE_BOOTSTRAP_ADMIN_EMAIL", "HEALTHCORE_BOOTSTRAP_ADMIN_PASSWORD",
):
    os.environ.pop(key, None)
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


@pytest.fixture
def client():
    """A TestClient with a cleared isolated TinyDB for each test."""
    from app.db.tinydb import get_db
    from app.main import app

    db = get_db()
    for table_name in ("users", "profiles", "password_reset_tokens", "suppliers", "incidents", "incident_results"):
        db.table(table_name).truncate()
    with TestClient(app) as test_client:
        yield test_client
    for table_name in ("users", "profiles", "password_reset_tokens", "suppliers", "incidents", "incident_results"):
        db.table(table_name).truncate()


@pytest.fixture
def register_user(client):
    """Register and return (user JSON, bearer headers)."""
    def create(email="user@example.com", password="safe-password-123", profile=None):
        response = client.post("/users", json={"email": email, "password": password, "profile": profile})
        assert response.status_code == 201, response.text
        user = response.json()
        token = client.post("/auth/login", json={"email": email, "password": password}).json()["access_token"]
        return user, {"Authorization": f"Bearer {token}"}
    return create


@pytest.fixture
def register_admin(client):
    """Create an admin account directly through the public registration contract."""
    def create(email="admin@example.com", password="safe-password-123"):
        from app.db.tinydb import get_db

        response = client.post("/users", json={"email": email, "password": password})
        assert response.status_code == 201, response.text
        user_id = response.json()["id"]
        get_db().table("users").update({"role": "admin"}, doc_ids=[user_id])
        token = client.post("/auth/login", json={"email": email, "password": password}).json()["access_token"]
        return {"Authorization": f"Bearer {token}"}
    return create
