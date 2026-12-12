import math

import pytest

from app.models.supplier import SupplierCreate


def payload(**updates):
    value = {
        "name": "  Example Labs  ", "country": "USA", "categories": ["laboratory_services"],
        "monthly_rate": 100.5, "currency": "USD", "status": "active",
        "compliance_agreement": "BAA", "contract_renewal_date": "2027-02-28",
        "contact_email": "vendor@example.com", "notes": "synthetic",
    }
    value.update(updates)
    return value


def test_supplier_routes_require_authenticated_session(client):
    assert client.get("/suppliers").status_code == 401
    assert client.post("/suppliers", json=payload()).status_code == 401


def test_create_list_filter_detail_and_unknown_category_contract(client, register_user):
    _, headers = register_user()
    created = client.post("/suppliers", headers=headers, json=payload())
    assert created.status_code == 201, created.text
    item = created.json()
    assert item["name"] == "Example Labs"
    assert item["updated_at"]
    assert "id" in item
    assert client.get("/suppliers", headers=headers).json() == [item]
    assert client.get("/suppliers?country=USA&category=laboratory_services", headers=headers).json() == [item]
    assert client.get("/suppliers?category=unknown", headers=headers).json() == []
    assert client.get("/suppliers?country=US", headers=headers).status_code == 422
    assert client.get(f"/suppliers/{item['id']}", headers=headers).json()["id"] == item["id"]
    assert client.get("/suppliers/999", headers=headers).status_code == 404


@pytest.mark.parametrize("changes", [
    {"name": "  "}, {"categories": []}, {"categories": ["unknown"]},
    {"country": "USA", "currency": "GBP"}, {"country": "UK", "currency": "USD"},
    {"monthly_rate": 0}, {"monthly_rate": -1}, {"monthly_rate": True},
    {"monthly_rate": float("nan")}, {"monthly_rate": float("inf")},
    {"status": "deleted"}, {"country": "CA"}, {"contact_email": "not-email"},
    {"contract_renewal_date": "2027-02-30"}, {"contract_renewal_date": "02/28/2027"},
    {"extra": "forbidden"},
])
def test_supplier_model_rejects_invalid_boundaries(changes):
    with pytest.raises(ValueError):
        SupplierCreate.model_validate(payload(**changes))


def test_create_and_patch_reject_invalid_input(client, register_user):
    _, headers = register_user()
    assert client.post("/suppliers", headers=headers, json=payload(extra="no")).status_code == 422
    created = client.post("/suppliers", headers=headers, json=payload())
    supplier_id = created.json()["id"]
    assert client.patch(f"/suppliers/{supplier_id}/rate", headers=headers, json={"monthly_rate": True}).status_code == 422
    assert client.patch(f"/suppliers/{supplier_id}/rate", headers=headers, json={"monthly_rate": 120, "status": "suspended"}).status_code == 422
    assert client.patch(f"/suppliers/{supplier_id}/status", headers=headers, json={"status": "removed"}).status_code == 422
    assert client.patch(f"/suppliers/{supplier_id}/status", headers=headers, json={"status": "active", "notes": "extra"}).status_code == 422


def test_rate_update_only_changes_rate_and_timestamp_and_status_is_persistent(client, register_user):
    _, headers = register_user()
    original = client.post("/suppliers", headers=headers, json=payload()).json()
    changed = client.patch(f"/suppliers/{original['id']}/rate", headers=headers, json={"monthly_rate": 250})
    assert changed.status_code == 200
    body = changed.json()
    assert body["monthly_rate"] == 250
    assert body["name"] == original["name"] and body["currency"] == original["currency"]
    assert body["updated_at"]
    suspended = client.patch(f"/suppliers/{original['id']}/status", headers=headers, json={"status": "suspended"})
    assert suspended.json()["status"] == "suspended"
    assert client.get(f"/suppliers/{original['id']}", headers=headers).json()["status"] == "suspended"
    assert client.patch("/suppliers/999/rate", headers=headers, json={"monthly_rate": 12}).status_code == 404
    assert client.patch("/suppliers/999/status", headers=headers, json={"status": "active"}).status_code == 404