from datetime import datetime, timedelta, timezone

import jwt
import pytest

from app.core import security
from app.core.security import hash_password, verify_password
from app.models.user import User, UserRole
from app.repositories.user_repository import UserRepository


def test_register_login_and_me_never_expose_password_hash(client):
    registered = client.post("/users", json={"email": "Person@Example.com", "password": "password-123"})
    assert registered.status_code == 201
    body = registered.json()
    assert body["email"] == "person@example.com"
    assert "hashed_password" not in body
    token = client.post("/auth/login", json={"email": "PERSON@example.com", "password": "password-123"}).json()["access_token"]
    me = client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["email"] == "person@example.com"
    assert "hashed_password" not in me.text


@pytest.mark.parametrize("payload", [
    {"email": "bad", "password": "password-123"},
    {"email": "valid@example.com", "password": ""},
    {"email": "valid@example.com", "password": "x" * 129},
    {"email": "valid@example.com", "password": "password-123", "role": "admin"},
])
def test_registration_rejects_invalid_or_privileged_payload(client, payload):
    assert client.post("/users", json=payload).status_code == 422


def test_duplicate_registration_and_bad_login_are_safe(client):
    payload = {"email": "duplicate@example.com", "password": "password-123"}
    assert client.post("/users", json=payload).status_code == 201
    conflict = client.post("/users", json=payload)
    assert conflict.status_code == 409
    assert client.post("/auth/login", json={**payload, "password": "wrong"}).status_code == 401
    assert client.post("/auth/login", json={"email": "absent@example.com", "password": "wrong"}).status_code == 401


def test_forgot_password_does_not_enumerate_accounts(client):
    client.post("/users", json={"email": "known@example.com", "password": "password-123"})
    known = client.post("/auth/forgot-password", json={"email": "known@example.com"})
    unknown = client.post("/auth/forgot-password", json={"email": "absent@example.com"})
    assert known.status_code == unknown.status_code == 200
    assert known.json() == unknown.json()


def test_password_reset_is_non_consuming_for_validate_and_one_time_on_reset(client):
    client.post("/users", json={"email": "reset@example.com", "password": "old-password"})
    from app.services.password_service import PasswordService
    user = UserRepository().get_by_email("reset@example.com")
    token = PasswordService().issue_reset(user)
    assert client.post("/auth/reset-password/validate", json={"token": token}).status_code == 200
    assert client.post("/auth/reset-password/validate", json={"token": token}).status_code == 200
    changed = client.post("/auth/reset-password", json={"token": token, "new_password": "new-password"})
    assert changed.status_code == 200
    assert client.post("/auth/reset-password", json={"token": token, "new_password": "other-password"}).status_code == 400
    assert client.post("/auth/login", json={"email": "reset@example.com", "password": "new-password"}).status_code == 200


def test_new_reset_token_invalidates_previous_token(client):
    client.post("/users", json={"email": "again@example.com", "password": "old-password"})
    from app.services.password_service import PasswordService
    user = UserRepository().get_by_email("again@example.com")
    service = PasswordService()
    previous = service.issue_reset(user)
    current = service.issue_reset(user)
    assert not service.is_reset_token_valid(previous)
    assert service.is_reset_token_valid(current)


def test_reset_and_change_password_schema_limits_and_extra_fields(client, register_user):
    _, headers = register_user()
    assert client.post("/auth/reset-password", json={"token": "x", "new_password": "short"}).status_code == 422
    assert client.post("/auth/change-password", headers=headers, json={"current_password": "x", "new_password": "x" * 129}).status_code == 422
    assert client.post("/auth/login", json={"email": "user@example.com", "password": "safe-password-123", "extra": True}).status_code == 422


def test_change_password_requires_current_password_and_invalidates_reset_tokens(client, register_user):
    user, headers = register_user(password="current-password")
    from app.services.password_service import PasswordService
    persisted = UserRepository().get_by_id(user["id"])
    reset = PasswordService().issue_reset(persisted)
    failed = client.post("/auth/change-password", headers=headers, json={"current_password": "wrong", "new_password": "next-password"})
    assert failed.status_code == 400
    changed = client.post("/auth/change-password", headers=headers, json={"current_password": "current-password", "new_password": "next-password"})
    assert changed.status_code == 200
    assert not PasswordService().is_reset_token_valid(reset)
    assert client.post("/auth/login", json={"email": "user@example.com", "password": "next-password"}).status_code == 200


@pytest.mark.parametrize("authorization", [None, "Bearer broken", "Basic abc"])
def test_protected_me_rejects_missing_or_malformed_credentials(client, authorization):
    headers = {} if authorization is None else {"Authorization": authorization}
    assert client.get("/auth/me", headers=headers).status_code == 401


def test_access_tokens_reject_non_numeric_subject_deleted_and_inactive_users(client, register_user):
    user, _ = register_user()
    invalid_subject = security.jwt.encode({"sub": "not-an-id", "exp": datetime.now(timezone.utc) + timedelta(minutes=5)}, security._JWT_SECRET, algorithm="HS256")
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {invalid_subject}"}).status_code == 401
    UserRepository().delete(user["id"])
    access = security.create_access_token(str(user["id"]))
    assert client.get("/auth/me", headers={"Authorization": f"Bearer {access}"}).status_code == 401


def test_security_password_hashing_and_jwt_purpose(monkeypatch):
    encoded = hash_password("strong-password")
    assert encoded != "strong-password"
    assert verify_password("strong-password", encoded)
    assert not verify_password("wrong-password", encoded)
    access = security.create_access_token("42")
    claims = security.decode_access_token(access)
    assert claims["sub"] == "42" and claims["purpose"] == "access"
    legacy = jwt.encode({"sub": "42", "exp": datetime.now(timezone.utc) + timedelta(minutes=5)}, security._JWT_SECRET, algorithm="HS256")
    assert security.decode_access_token(legacy)["sub"] == "42"
    wrong_purpose = jwt.encode({"sub": "42", "purpose": "password_reset", "exp": datetime.now(timezone.utc) + timedelta(minutes=5)}, security._JWT_SECRET, algorithm="HS256")
    with pytest.raises(jwt.InvalidTokenError):
        security.decode_access_token(wrong_purpose)
    with pytest.raises(jwt.InvalidTokenError):
        security.decode_password_reset_token(access)


def test_security_rejects_expired_and_tampered_tokens(monkeypatch):
    expired = jwt.encode({"sub": "42", "purpose": "access", "exp": datetime.now(timezone.utc) - timedelta(seconds=1)}, security._JWT_SECRET, algorithm="HS256")
    with pytest.raises(jwt.ExpiredSignatureError):
        security.decode_access_token(expired)
    token = security.create_access_token("42")
    with pytest.raises(jwt.InvalidTokenError):
        security.decode_access_token(token + "tampered")


def test_security_requires_configured_secret(monkeypatch):
    monkeypatch.setattr(security, "_JWT_SECRET", "")
    with pytest.raises(RuntimeError):
        security.create_access_token("1")
    with pytest.raises(RuntimeError):
        security.decode_access_token("anything")


def test_forgot_password_response_remains_generic_when_secret_missing(client, monkeypatch):
    client.post("/users", json={"email": "configured@example.com", "password": "password-123"})
    monkeypatch.setattr(security, "_JWT_SECRET", "")
    existing = client.post("/auth/forgot-password", json={"email": "configured@example.com"})
    absent = client.post("/auth/forgot-password", json={"email": "absent@example.com"})
    assert existing.status_code == absent.status_code == 200
    assert existing.json() == absent.json()


def test_users_and_profiles_enforce_roles_and_ownership(client, register_user, register_admin):
    first, first_headers = register_user("first@example.com")
    second, second_headers = register_user("second@example.com")
    assert client.get("/users", headers=first_headers).status_code == 403
    assert client.get(f"/users/{second['id']}", headers=first_headers).status_code == 403
    assert client.put(f"/users/{first['id']}", headers=first_headers, json={"role": "admin"}).status_code == 403
    assert client.get(f"/profiles/{second['id']}", headers=first_headers).status_code == 403
    admin_headers = register_admin()
    assert client.get("/users", headers=admin_headers).status_code == 200
    updated = client.put(f"/users/{second['id']}", headers=admin_headers, json={"role": "manager", "is_active": False})
    assert updated.status_code == 200
    assert updated.json()["role"] == "manager"
    assert client.get("/auth/me", headers=second_headers).status_code == 401


def test_profile_crud_duplicate_and_user_delete_cascade(client, register_user):
    user, headers = register_user()
    created = client.post("/profiles/me", headers=headers, json={"name": "Alex", "phone": "+1 512 555 0100"})
    assert created.status_code == 201
    assert created.json()["phone"].startswith("+1")
    assert client.post("/profiles/me", headers=headers, json={"name": "Duplicate"}).status_code == 409
    assert client.get("/profiles/me", headers=headers).status_code == 200
    assert client.put("/profiles/me", headers=headers, json={"name": "Updated"}).json()["name"] == "Updated"
    assert client.delete(f"/users/{user['id']}", headers=headers).status_code == 204
    assert client.get(f"/profiles/{user['id']}", headers=headers).status_code == 401


def test_profile_me_not_found_and_update_requires_existing_profile(client, register_user):
    _, headers = register_user()
    assert client.get("/profiles/me", headers=headers).status_code == 404
    assert client.put("/profiles/me", headers=headers, json={"name": "No profile"}).status_code == 404
    assert client.put("/profiles/999", headers=headers, json={"name": "No user"}).status_code == 403
    assert client.delete("/profiles/999", headers=headers).status_code == 403


def test_admin_can_create_and_manage_another_profile(client, register_user, register_admin):
    target, target_headers = register_user("target@example.com")
    admin_headers = register_admin()
    create = client.post(f"/profiles/{target['id']}", headers=admin_headers, json={"name": "Target", "phone": "+1 512 555 0100"})
    assert create.status_code == 201
    assert client.post(f"/profiles/{target['id']}", headers=admin_headers, json={"name": "Duplicate"}).status_code == 409
    assert client.get(f"/profiles/{target['id']}", headers=admin_headers).status_code == 200
    assert client.put(f"/profiles/{target['id']}", headers=admin_headers, json={"address": "Austin"}).json()["address"] == "Austin"
    assert client.delete(f"/profiles/{target['id']}", headers=admin_headers).status_code == 204
    assert client.get("/profiles/me", headers=target_headers).status_code == 404


def test_admin_profile_create_nonexistent_user_returns_not_found(client, register_admin):
    headers = register_admin()
    assert client.post("/profiles/999", headers=headers, json={"name": "Orphan"}).status_code == 404
    assert client.get("/profiles/999", headers=headers).status_code == 404
    assert client.put("/profiles/999", headers=headers, json={"name": "Missing"}).status_code == 404
    assert client.delete("/profiles/999", headers=headers).status_code == 404


def test_profile_routes_reject_invalid_payloads(client, register_user):
    _, headers = register_user()
    assert client.post("/profiles/me", headers=headers, json={"unexpected": "field"}).status_code == 422
    assert client.post("/profiles/me", headers=headers, json={"phone": "not a phone"}).status_code == 422
