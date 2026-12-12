"""Exercise auth handlers and their policies directly, with isolated repositories."""

from datetime import datetime, timedelta, timezone
from unittest.mock import create_autospec

import jwt
import pytest
from fastapi import BackgroundTasks, HTTPException
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import ValidationError

from app.api import deps
from app.api.routes import auth
from app.core import security
from app.models.user import User, UserRole
from app.repositories.password_reset_repository import PasswordResetRepository
from app.repositories.user_repository import UserRepository
from app.schemas.auth import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    ResetPasswordRequest,
)
from app.schemas.profile import ProfileRead
from app.services import password_service
from app.services.user_service import UserService


@pytest.fixture(scope="module")
def account():
    return User(
        id=42,
        email="member@example.com",
        hashed_password=security.hash_password("original-password"),
        role=UserRole.MANAGER,
    )


@pytest.fixture
def clock(monkeypatch):
    class FrozenClock(datetime):
        @classmethod
        def now(cls, tz=None):
            return now.replace(tzinfo=None) if tz is None else now.astimezone(tz)

    now = FrozenClock(2026, 1, 1, 12, tzinfo=timezone.utc)
    monkeypatch.setattr(security, "datetime", FrozenClock)
    monkeypatch.setattr(password_service, "datetime", FrozenClock)
    monkeypatch.setattr(jwt.api_jwt, "datetime", FrozenClock)
    return now


@pytest.fixture
def users(monkeypatch, account):
    repository = create_autospec(UserRepository, instance=True)
    repository.get_by_email.return_value = account
    repository.get_by_id.return_value = account
    repository.update_password_hash.return_value = account
    monkeypatch.setattr(auth, "UserRepository", lambda: repository)
    return repository


@pytest.fixture
def reset_tokens(monkeypatch, users):
    repository = create_autospec(PasswordResetRepository, instance=True)
    repository.is_valid.return_value = True
    repository.consume.return_value = True
    service = password_service.PasswordService(users=users, reset_tokens=repository)
    monkeypatch.setattr(auth, "PasswordService", lambda: service)
    return repository


@pytest.fixture
def account_service(monkeypatch, account):
    service = create_autospec(UserService, instance=True)
    service.get_user.return_value = account
    service.get_profile.return_value = None
    monkeypatch.setattr(deps, "get_user_service", lambda: service)
    return service


def test_login_issues_a_token_with_the_configured_expiry(users, account, clock, monkeypatch):
    monkeypatch.setattr(security, "_ACCESS_TOKEN_MINUTES", 15)
    tasks = BackgroundTasks()
    response = auth.login(LoginRequest(email="MEMBER@example.com", password="original-password"), tasks)
    claims = security.decode_access_token(response.access_token)

    users.get_by_email.assert_called_once_with(account.email)
    assert claims == {
        "sub": str(account.id),
        "purpose": "access",
        "exp": int((clock + timedelta(minutes=15)).timestamp()),
    }
    assert response.token_type == "bearer"
    assert [(task.func, task.args) for task in tasks.tasks] == [
        (auth.send_auth_notification, (account.email, "login")),
    ]


@pytest.mark.parametrize("changes, field", [
    ({"password": ""}, "password"),
    ({"password": "x" * 129}, "password"),
    ({"extra": True}, "extra"),
])
def test_login_rejects_invalid_input_at_the_schema_boundary(changes, field):
    data = {"email": "member@example.com", "password": "original-password", **changes}
    with pytest.raises(ValidationError) as error:
        LoginRequest.model_validate(data)
    assert error.value.errors()[0]["loc"] == (field,)


@pytest.mark.parametrize("state, password", [
    ("active", "wrong-password"),
    ("missing", "original-password"),
    ("inactive", "original-password"),
])
def test_login_rejects_bad_credentials_without_scheduling_mail(users, account, state, password):
    users.get_by_email.return_value = {
        "active": account,
        "missing": None,
        "inactive": account.model_copy(update={"is_active": False}),
    }[state]
    tasks = BackgroundTasks()

    with pytest.raises(HTTPException) as error:
        auth.login(LoginRequest(email=account.email, password=password), tasks)

    assert error.value.status_code == 401
    assert error.value.detail == "Incorrect email or password"
    assert not tasks.tasks


def test_login_reports_missing_signing_configuration(users, account, monkeypatch):
    monkeypatch.setattr(security, "_JWT_SECRET", "")
    tasks = BackgroundTasks()
    with pytest.raises(HTTPException) as error:
        auth.login(LoginRequest(email=account.email, password="original-password"), tasks)
    assert error.value.status_code == 503
    assert not tasks.tasks


def test_forgot_password_issues_one_reset_and_schedules_the_link(reset_tokens, account, clock, monkeypatch):
    monkeypatch.setenv("HEALTHCORE_FRONTEND_URL", "https://portal.example.com/")
    tasks = BackgroundTasks()
    auth.forgot_password(ForgotPasswordRequest(email=account.email), tasks)

    task, = tasks.tasks
    assert task.func is auth.send_auth_notification
    email, event, link = task.args
    assert (email, event) == (account.email, "password_reset")
    prefix, token = link.split("?token=", 1)
    assert prefix == "https://portal.example.com/reset-password"
    claims = security.decode_password_reset_token(token)
    expiry = clock + timedelta(minutes=password_service.RESET_TOKEN_MINUTES)
    assert claims["sub"] == str(account.id)
    assert claims["exp"] == int(expiry.timestamp())
    reset_tokens.issue.assert_called_once_with(account.id, claims["jti"], expiry)


@pytest.mark.parametrize("state", ["missing", "inactive", "unpersisted", "signing unavailable"])
def test_forgot_password_keeps_response_generic_without_issuing_a_reset(
    reset_tokens, users, account, monkeypatch, state,
):
    request = ForgotPasswordRequest(email=account.email)
    known_response = auth.forgot_password(request, BackgroundTasks())
    reset_tokens.issue.reset_mock()
    users.get_by_email.return_value = {
        "missing": None,
        "inactive": account.model_copy(update={"is_active": False}),
        "unpersisted": account.model_copy(update={"id": None}),
        "signing unavailable": account,
    }[state]
    if state == "signing unavailable":
        monkeypatch.setattr(security, "_JWT_SECRET", "")

    tasks = BackgroundTasks()
    assert auth.forgot_password(request, tasks) == known_response
    assert not tasks.tasks
    reset_tokens.issue.assert_not_called()


def test_validate_reset_accepts_a_valid_token_without_consuming_it(reset_tokens, account, clock):
    token = security.create_password_reset_token(str(account.id), "reset-id", clock + timedelta(seconds=1))

    assert auth.validate_reset_token(token).message == "Reset token is valid."
    assert auth.validate_reset_token(token).message == "Reset token is valid."

    assert reset_tokens.is_valid.call_count == 2
    reset_tokens.is_valid.assert_called_with(account.id, "reset-id")
    reset_tokens.consume.assert_not_called()


def test_validate_reset_rejects_a_token_at_the_expiry_boundary(reset_tokens, account, clock):
    token = security.create_password_reset_token(str(account.id), "expired-id", clock)
    with pytest.raises(HTTPException) as error:
        auth.validate_reset_token(token)
    assert error.value.status_code == 400
    reset_tokens.is_valid.assert_not_called()
    reset_tokens.consume.assert_not_called()


@pytest.mark.parametrize("kind", ["malformed", "access", "already used"])
def test_validate_reset_rejects_an_invalid_or_used_token(reset_tokens, account, clock, kind):
    reset_tokens.is_valid.return_value = False
    tokens = {
        "malformed": "not-a-signed-token",
        "access": security.create_access_token(str(account.id)),
        "already used": security.create_password_reset_token(str(account.id), "used-id", clock + timedelta(minutes=1)),
    }
    with pytest.raises(HTTPException) as error:
        auth.validate_reset_token(tokens[kind])
    assert error.value.status_code == 400
    reset_tokens.consume.assert_not_called()


def test_reset_password_accepts_the_minimum_length_and_consumes_the_token_once(reset_tokens, users, account, clock):
    reset_tokens.consume.side_effect = [True, False]
    token = security.create_password_reset_token(str(account.id), "reset-id", clock + timedelta(minutes=1))
    request = ResetPasswordRequest(token=token, new_password="12345678")

    assert auth.reset_password(request).message == "Password has been reset successfully."
    with pytest.raises(HTTPException) as error:
        auth.reset_password(request)

    assert error.value.status_code == 400
    reset_tokens.consume.assert_called_with(account.id, "reset-id")
    reset_tokens.invalidate_for_user.assert_called_once_with(account.id)
    assert users.update_password_hash.call_count == 1
    user_id, updated_hash = users.update_password_hash.call_args.args
    assert user_id == account.id
    assert security.verify_password(request.new_password, updated_hash)


def test_reset_password_rejects_expired_tokens_without_writing(reset_tokens, users, account, clock):
    token = security.create_password_reset_token(str(account.id), "expired-id", clock)
    with pytest.raises(HTTPException) as error:
        auth.reset_password(ResetPasswordRequest(token=token, new_password="next-password"))
    assert error.value.status_code == 400
    reset_tokens.consume.assert_not_called()
    users.update_password_hash.assert_not_called()


def test_reset_password_rejects_a_password_below_the_minimum():
    with pytest.raises(ValidationError) as error:
        ResetPasswordRequest(token="fixture-token", new_password="1234567")
    assert error.value.errors()[0]["loc"] == ("new_password",)


def test_change_password_updates_the_hash_and_invalidates_reset_tokens(reset_tokens, users, account):
    request = ChangePasswordRequest(current_password="original-password", new_password="next-password")
    assert auth.change_password(request, account).message == "Password changed successfully."

    assert users.update_password_hash.call_count == 1
    user_id, updated_hash = users.update_password_hash.call_args.args
    assert user_id == account.id
    assert security.verify_password(request.new_password, updated_hash)
    assert not security.verify_password(request.current_password, updated_hash)
    reset_tokens.invalidate_for_user.assert_called_once_with(account.id)


@pytest.mark.parametrize("changes, field", [
    ({"current_password": ""}, "current_password"),
    ({"new_password": "x" * 129}, "new_password"),
])
def test_change_password_rejects_fields_outside_the_schema_bounds(changes, field):
    data = {"current_password": "original-password", "new_password": "next-password", **changes}
    with pytest.raises(ValidationError) as error:
        ChangePasswordRequest.model_validate(data)
    assert error.value.errors()[0]["loc"] == (field,)


def test_change_password_rejects_the_wrong_current_password(reset_tokens, users, account):
    request = ChangePasswordRequest(current_password="wrong-password", new_password="next-password")
    with pytest.raises(HTTPException) as error:
        auth.change_password(request, account)
    assert error.value.status_code == 400
    users.update_password_hash.assert_not_called()
    reset_tokens.invalidate_for_user.assert_not_called()


def test_change_password_reports_an_account_deleted_before_the_write(reset_tokens, users, account):
    users.update_password_hash.return_value = None
    request = ChangePasswordRequest(current_password="original-password", new_password="next-password")
    with pytest.raises(HTTPException) as error:
        auth.change_password(request, account)
    assert error.value.status_code == 404
    reset_tokens.invalidate_for_user.assert_not_called()


@pytest.mark.parametrize("has_profile", [True, False])
def test_me_returns_the_current_account_with_an_optional_profile(account, account_service, has_profile):
    token = security.create_access_token(str(account.id))
    credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)
    profile = ProfileRead(id=1, user_id=account.id, name="Member") if has_profile else None
    account_service.get_profile.return_value = profile

    response = auth.auth_me(deps.get_current_user(credentials), account_service)

    account_service.get_user.assert_called_once_with(account.id)
    account_service.get_profile.assert_called_once_with(account.id)
    assert response.email == account.email
    assert response.role == UserRole.MANAGER
    assert response.profile == profile


@pytest.mark.parametrize("kind", ["missing", "malformed", "expired", "non-numeric subject"])
def test_me_session_rejects_unusable_credentials(account, account_service, clock, monkeypatch, kind):
    monkeypatch.setattr(security, "_ACCESS_TOKEN_MINUTES", 0)
    expired = security.create_access_token(str(account.id))
    monkeypatch.setattr(security, "_ACCESS_TOKEN_MINUTES", 15)
    tokens = {
        "missing": None,
        "malformed": "not-a-signed-token",
        "expired": expired,
        "non-numeric subject": security.create_access_token("invalid-id"),
    }
    token = tokens[kind]
    credentials = None if token is None else HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)

    with pytest.raises(HTTPException) as error:
        deps.get_current_user(credentials)

    assert error.value.status_code == 401
    account_service.get_user.assert_not_called()


@pytest.mark.parametrize("deleted", [True, False])
def test_me_session_rejects_deleted_or_inactive_accounts(account, account_service, deleted):
    account_service.get_user.return_value = None if deleted else account.model_copy(update={"is_active": False})
    token = security.create_access_token(str(account.id))
    credentials = HTTPAuthorizationCredentials(scheme="Bearer", credentials=token)

    with pytest.raises(HTTPException) as error:
        deps.get_current_user(credentials)

    assert error.value.status_code == 401
    account_service.get_profile.assert_not_called()
