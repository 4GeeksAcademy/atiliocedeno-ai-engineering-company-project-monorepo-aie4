import io
from uuid import uuid4

import pytest

from app.api.routes import incidents
from app.db.tinydb import get_db


def valid_incident(**updates):
    data = {"title": "Printer issue", "description": "Printer is offline", "category": "it_system", "origin": "branch", "branch": "central"}
    data.update(updates)
    return data


def csv_bytes():
    return b"incident_id,date,clinic_id,country,category,description,status,patient_id,satisfaction_score\n000001,2024-01-01,US-TX-01,US,APPOINTMENT,Patient reports delay,CLOSED,HC-ABC123,4\n"


def test_incident_routes_require_auth(client):
    assert client.post("/api/incidents", json=valid_incident()).status_code == 401
    assert client.get("/api/incidents").status_code == 401
    assert client.get("/api/incidents/summary").status_code == 401
    assert client.post("/api/incidents/analyze", files={"file": ("x.csv", csv_bytes())}).status_code == 401
    assert client.get("/api/incidents/results/export").status_code == 401


def test_create_list_detail_and_summary_contract(client, register_user):
    _, headers = register_user()
    created = client.post("/api/incidents", headers=headers, json=valid_incident(extra="ignored"))
    assert created.status_code == 201, created.text
    incident = created.json()
    assert incident["status"] == "open"
    assert incident["created_at"] == incident["updated_at"]
    assert client.get("/api/incidents", headers=headers).json() == [incident]
    assert client.get(f"/api/incidents/{incident['id']}", headers=headers).json()["id"] == incident["id"]
    assert client.get("/api/incidents/not-a-uuid", headers=headers).status_code == 404
    assert client.get(f"/api/incidents/{uuid4()}", headers=headers).status_code == 404
    summary = client.get("/api/incidents/summary", headers=headers).json()
    assert summary["total"] == 1 and summary["by_status"]["open"] == 1
    assert client.get("/api/incidents?status=unknown", headers=headers).status_code == 400
    assert client.get("/api/incidents?branch=unknown", headers=headers).status_code == 400


@pytest.mark.parametrize("body", [b"{", b"[]", b'"not-object"', b"null"])
def test_create_rejects_malformed_or_non_object_json(client, register_user, body):
    _, headers = register_user()
    response = client.post("/api/incidents", headers={**headers, "Content-Type": "application/json"}, content=body)
    assert response.status_code == 400
    assert response.json()["detail"]["field"] == "body"


@pytest.mark.parametrize("updates", [
    {"title": " "}, {"title": "x" * 121}, {"description": " "},
    {"category": "unknown"}, {"origin": "unknown"}, {"branch": "unknown"}, {"title": 4},
])
def test_create_rejects_invalid_required_fields(client, register_user, updates):
    _, headers = register_user()
    response = client.post("/api/incidents", headers=headers, json=valid_incident(**updates))
    assert response.status_code == 400


def test_status_transition_rejection_does_not_mutate_record(client, register_user):
    _, headers = register_user()
    created = client.post("/api/incidents", headers=headers, json=valid_incident()).json()
    invalid = client.patch(f"/api/incidents/{created['id']}/status", headers=headers, json={"status": "resolved", "extra": True})
    assert invalid.status_code == 400
    unchanged = client.get(f"/api/incidents/{created['id']}", headers=headers).json()
    assert unchanged["status"] == "open" and unchanged["updated_at"] == created["updated_at"]
    progressed = client.patch(f"/api/incidents/{created['id']}/status", headers=headers, json={"status": "in_progress"})
    assert progressed.status_code == 200
    resolved = client.patch(f"/api/incidents/{created['id']}/status", headers=headers, json={"status": "resolved"})
    assert resolved.status_code == 200
    terminal = client.patch(f"/api/incidents/{created['id']}/status", headers=headers, json={"status": "open"})
    assert terminal.status_code == 400
    assert client.patch(f"/api/incidents/{uuid4()}/status", headers=headers, json={"status": "open"}).status_code == 404


def test_upload_analysis_and_export_are_authenticated_and_privacy_safe(client, register_user):
    _, headers = register_user()
    upload = client.post("/api/incidents/analyze", headers=headers, files={"file": ("data.csv", csv_bytes(), "text/csv")})
    assert upload.status_code == 200, upload.text
    assert "HC-ABC123" not in upload.text
    exported = client.get("/api/incidents/results/export", headers=headers)
    assert exported.status_code == 200
    assert exported.headers["content-type"].startswith("text/csv")
    assert exported.headers["content-disposition"] == 'attachment; filename="results.csv"'
    assert exported.headers["cache-control"] == "no-store"
    assert "HC-ABC123" not in exported.text


@pytest.mark.parametrize("filename,expected", [("data.txt", 415), ("data.csv", 400)])
def test_upload_rejects_bad_filename_or_csv(client, register_user, filename, expected):
    _, headers = register_user()
    content = b"not,csv headers\ninvalid"
    response = client.post("/api/incidents/analyze", headers=headers, files={"file": (filename, content, "text/csv")})
    assert response.status_code == expected
    assert "not,csv headers" not in response.text


def test_missing_upload_is_sanitized(client, register_user):
    _, headers = register_user()
    response = client.post("/api/incidents/analyze", headers=headers)
    assert response.status_code == 422
    assert "invalid_upload" in response.text


def test_large_upload_is_rejected_and_upload_is_closed(client, register_user, monkeypatch):
    _, headers = register_user()
    monkeypatch.setattr(incidents, "MAX_UPLOAD_BYTES", 1)
    response = client.post("/api/incidents/analyze", headers=headers, files={"file": ("data.csv", csv_bytes(), "text/csv")})
    assert response.status_code == 413


def test_failed_upload_keeps_latest_successful_aggregate(client, register_user):
    _, headers = register_user()
    success = client.post("/api/incidents/analyze", headers=headers, files={"file": ("data.csv", csv_bytes(), "text/csv")})
    assert success.status_code == 200
    previous = client.get("/api/incidents/results/export", headers=headers).text
    failure = client.post("/api/incidents/analyze", headers=headers, files={"file": ("bad.csv", b"bad", "text/csv")})
    assert failure.status_code == 400
    assert client.get("/api/incidents/results/export", headers=headers).text == previous


def test_export_without_an_analysis_is_404_and_storage_error_is_safe(client, register_user, monkeypatch):
    _, headers = register_user()
    assert client.get("/api/incidents/results/export", headers=headers).status_code == 404
    monkeypatch.setattr(incidents.IncidentResultsRepository, "latest", lambda *_: (_ for _ in ()).throw(RuntimeError("private sentinel")))
    response = client.get("/api/incidents/results/export", headers=headers)
    assert response.status_code == 500
    assert "private sentinel" not in response.text


def test_incident_summary_storage_failure_is_sanitized(client, register_user, monkeypatch):
    _, headers = register_user()
    monkeypatch.setattr(incidents, "get_db", lambda: (_ for _ in ()).throw(RuntimeError("private sentinel")))
    response = client.get("/api/incidents/summary", headers=headers)
    assert response.status_code == 500
    assert "private sentinel" not in response.text