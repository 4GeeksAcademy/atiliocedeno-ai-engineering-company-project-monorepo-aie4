"""Inventory integration tests with isolated PostgreSQL schemas and TinyDB."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import timedelta
import os
from threading import Barrier
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from uuid import UUID, uuid4

from fastapi.testclient import TestClient
import psycopg2
from psycopg2 import sql
from psycopg2.errors import ForeignKeyViolation
from psycopg2.extensions import cursor
import pytest
from sqlmodel import Session, select

from app.db import supabase
from app.main import app
from app.models.inventory import SupplyConsumption, SupplyDelivery
from app.repositories import inventory_repository
from app.repositories.user_repository import UserRepository
from app.services.inventory_service import inventory_user_uuid
from scripts.seed_inventory import seed_inventory


SUPPLY = {
    "name": "Synthetic nitrile gloves",
    "sku": "TEST-PPE-001",
    "category": "ppe",
    "unit": "box",
    "country": "US",
}


@pytest.fixture
def postgres_client(monkeypatch):
    test_url = os.getenv("HEALTHCORE_TEST_DATABASE_URL")
    if not test_url:
        pytest.skip("Set HEALTHCORE_TEST_DATABASE_URL to a disposable PostgreSQL database.")

    schema = f"inventory_test_{uuid4().hex}"
    with closing(psycopg2.connect(test_url)) as connection, connection:
        with connection.cursor() as statement:
            statement.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))
    parts = urlsplit(test_url)
    query = dict(parse_qsl(parts.query))
    query["options"] = f"-csearch_path={schema}"
    monkeypatch.setenv("DATABASE_URL", urlunsplit(parts._replace(query=urlencode(query))))

    statements = []

    class CountingCursor(cursor):
        def execute(self, query, variables=None):
            statements.append(str(query))
            return super().execute(query, variables)

    create_engine = supabase.create_engine

    def counting_engine(*args, **kwargs):
        return create_engine(*args, **kwargs, connect_args={"cursor_factory": CountingCursor})

    monkeypatch.setattr(supabase, "create_engine", counting_engine)
    supabase.get_engine.cache_clear()
    engine = None
    try:
        with TestClient(app) as client:
            engine = supabase.get_engine()
            yield client, engine, statements
    finally:
        if engine is not None:
            engine.dispose()
        supabase.get_engine.cache_clear()


def register_user(client):
    account = {"email": f"inventory-{uuid4().hex}@example.com", "password": "synthetic-password"}
    registered = client.post("/users", json=account)
    assert registered.status_code == 201, registered.text
    logged_in = client.post("/auth/login", json=account)
    assert logged_in.status_code == 200, logged_in.text
    token = logged_in.json()["access_token"]
    user = UserRepository().get_by_id(registered.json()["id"])
    assert user is not None
    return user, {"Authorization": f"Bearer {token}"}


def create_supply(client, headers, **changes):
    response = client.post("/inventory/products", headers=headers, json={**SUPPLY, **changes})
    assert response.status_code == 201, response.text
    return response.json()


def inbound(supply_id, quantity=100, **changes):
    return {"supply_id": supply_id, "quantity": quantity, "clinic_id": 1, "vendor_name": "Test vendor", **changes}


def outbound(supply_id, quantity=30, **changes):
    return {"supply_id": supply_id, "quantity": quantity, "clinic_id": 1, "consumption_type": "clinical_use", **changes}


def test_tinydb_remains_available_without_inventory_configuration(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    supabase.get_engine.cache_clear()
    try:
        with TestClient(app) as client:
            assert client.get("/health").json() == {"status": "ok"}
            _, headers = register_user(client)
            assert client.get("/auth/me", headers=headers).status_code == 200
            assert client.get("/inventory/products").status_code == 401
            assert client.get("/inventory/products", headers=headers).status_code == 503
    finally:
        supabase.get_engine.cache_clear()


def test_inventory_actor_uuid_is_stable_for_an_account_and_distinct_for_reused_ids():
    with TestClient(app) as client:
        user, _ = register_user(client)
    actor = UUID(inventory_user_uuid(user))
    assert actor.version == 5
    assert inventory_user_uuid(UserRepository().get_by_id(user.id)) == str(actor)
    recreated = user.model_copy(update={"created_at": user.created_at + timedelta(seconds=1)})
    assert inventory_user_uuid(recreated) != str(actor)


def test_stock_lifecycle_order_listing_and_audit_actor(postgres_client):
    client, _, _ = postgres_client
    user, headers = register_user(client)
    other_user, other_headers = register_user(client)
    product = create_supply(client, headers)
    supply_id = product["id"]
    assert product["current_stock"] == 0
    assert product["country"] == "US"

    delivery = client.post("/inventory/orders/inbound", headers=headers, json=inbound(supply_id))
    assert delivery.status_code == 201, delivery.text
    assert delivery.json()["user_uuid"] == inventory_user_uuid(user)
    assert client.get(f"/inventory/products/{supply_id}", headers=headers).json()["current_stock"] == 100

    consumption = client.post("/inventory/orders/outbound", headers=other_headers, json=outbound(supply_id))
    assert consumption.status_code == 201, consumption.text
    assert consumption.json()["user_uuid"] == inventory_user_uuid(other_user)
    assert client.get(f"/inventory/products/{supply_id}", headers=headers).json()["current_stock"] == 70

    rejected = client.post("/inventory/orders/outbound", headers=headers, json=outbound(supply_id, 80))
    assert rejected.status_code == 400
    assert rejected.json()["detail"] == "Insufficient stock for supply 'Synthetic nitrile gloves'. Available: 70, requested: 80."
    assert client.get("/inventory/products", headers=headers).json()[0]["current_stock"] == 70
    orders = client.get("/inventory/orders", headers=headers).json()
    assert [(order["type"], order["quantity"], order["user_uuid"]) for order in orders] == [
        ("outbound", 30, inventory_user_uuid(other_user)),
        ("inbound", 100, inventory_user_uuid(user)),
    ]
    assert all(order["supply"]["sku"] == SUPPLY["sku"] for order in orders)


@pytest.mark.parametrize(("method", "path", "payload"), [
    ("GET", "/inventory/products", None),
    ("POST", "/inventory/products", SUPPLY),
    ("GET", "/inventory/products/1", None),
    ("POST", "/inventory/orders/inbound", inbound(1)),
    ("POST", "/inventory/orders/outbound", outbound(1)),
    ("GET", "/inventory/orders", None),
])
def test_every_inventory_endpoint_requires_authentication(method, path, payload):
    with TestClient(app) as client:
        assert client.request(method, path, json=payload).status_code == 401


def test_input_constraints_and_missing_supplies(postgres_client):
    client, _, _ = postgres_client
    _, headers = register_user(client)
    supply_id = create_supply(client, headers)["id"]
    assert client.post("/inventory/products", headers=headers, json=SUPPLY).status_code == 409
    assert client.post(
        "/inventory/products", headers=headers, json={**SUPPLY, "sku": "NO-STOCK", "current_stock": 90},
    ).status_code == 422
    assert client.patch(f"/inventory/products/{supply_id}", headers=headers, json={"current_stock": 90}).status_code == 405
    assert client.post(
        "/inventory/products", headers=headers, json={**SUPPLY, "sku": "BAD-COUNTRY", "country": "CA"},
    ).status_code == 422
    assert client.get("/inventory/products/99999", headers=headers).status_code == 404

    for direction, make_payload in (("inbound", inbound), ("outbound", outbound)):
        path = f"/inventory/orders/{direction}"
        assert client.post(path, headers=headers, json=make_payload(99999)).status_code == 404
        for quantity in (0, -1, True, 2_147_483_648):
            invalid = client.post(path, headers=headers, json=make_payload(supply_id, quantity))
            assert invalid.status_code == 422
        for invalid in (
            make_payload(supply_id, clinic_id=0),
            make_payload(supply_id, clinic_id=13),
            make_payload(supply_id, user_uuid=str(uuid4())),
        ):
            assert client.post(path, headers=headers, json=invalid).status_code == 422

    invalid_type = outbound(supply_id, consumption_type="damaged")
    assert client.post("/inventory/orders/outbound", headers=headers, json=invalid_type).status_code == 422
    assert client.get("/inventory/orders", headers=headers).json() == []


def test_postgresql_enforces_the_supply_foreign_keys(postgres_client):
    _, engine, _ = postgres_client
    for order in (
        SupplyDelivery(**inbound(99999), user_uuid=str(uuid4())),
        SupplyConsumption(**outbound(99999), user_uuid=str(uuid4())),
    ):
        with Session(engine) as session:
            session.add(order)
            with pytest.raises(Exception) as failed:
                session.commit()
            assert isinstance(getattr(failed.value, "orig", None), ForeignKeyViolation)


def test_aggregate_and_join_queries_do_not_multiply_stock_or_query_per_row(postgres_client):
    client, _, statements = postgres_client
    _, headers = register_user(client)
    supply_id = create_supply(client, headers)["id"]
    other_id = create_supply(client, headers, sku="TEST-PPE-002", country="UK")["id"]
    for quantity in (100, 50):
        assert client.post("/inventory/orders/inbound", headers=headers, json=inbound(supply_id, quantity)).status_code == 201
    for quantity in (30, 20):
        assert client.post("/inventory/orders/outbound", headers=headers, json=outbound(supply_id, quantity)).status_code == 201
    assert client.post("/inventory/orders/inbound", headers=headers, json=inbound(other_id, 10, clinic_id=10)).status_code == 201

    statements.clear()
    products = client.get("/inventory/products", headers=headers).json()
    assert {product["id"]: product["current_stock"] for product in products} == {supply_id: 100, other_id: 10}
    assert len([query for query in statements if "medical_supply" in query and query.startswith("SELECT")]) == 1

    statements.clear()
    orders = client.get("/inventory/orders", headers=headers).json()
    assert len(orders) == 5
    assert len([query for query in statements if "medical_supply" in query and query.startswith("SELECT")]) == 2


def test_simultaneous_consumptions_cannot_overdraw_stock(postgres_client, monkeypatch):
    client, _, _ = postgres_client
    _, headers = register_user(client)
    supply_id = create_supply(client, headers)["id"]
    assert client.post("/inventory/orders/inbound", headers=headers, json=inbound(supply_id, 10)).status_code == 201
    contenders = Barrier(2)
    lock_supply = inventory_repository.lock_supply

    def simultaneous_lock(session, requested_id):
        contenders.wait(timeout=5)
        return lock_supply(session, requested_id)

    monkeypatch.setattr(inventory_repository, "lock_supply", simultaneous_lock)
    with ThreadPoolExecutor(max_workers=2) as worker:
        pending = [
            worker.submit(client.post, "/inventory/orders/outbound", headers=headers, json=outbound(supply_id, 7))
            for _ in range(2)
        ]
        assert sorted(result.result(timeout=15).status_code for result in pending) == [201, 400]
    assert client.get(f"/inventory/products/{supply_id}", headers=headers).json()["current_stock"] == 3
    assert len([order for order in client.get("/inventory/orders", headers=headers).json() if order["type"] == "outbound"]) == 1


def test_seed_is_idempotent_and_preserves_existing_rows(postgres_client):
    client, engine, _ = postgres_client
    user, headers = register_user(client)
    second_user, _ = register_user(client)
    existing_product = create_supply(client, headers, sku="EXISTING")
    with Session(engine) as session:
        assert seed_inventory(session, user) == (6, 4, 3)
    with Session(engine) as session:
        assert seed_inventory(session, second_user) == (0, 0, 0)
        assert len(session.exec(select(SupplyDelivery)).all()) == 4
        assert len(session.exec(select(SupplyConsumption)).all()) == 3
    products = client.get("/inventory/products", headers=headers).json()
    assert {product["sku"]: product["current_stock"] for product in products} == {
        "EXISTING": 0, "HCR-PPE-001": 120, "HCR-PPE-002": 75, "HCR-WND-001": 0,
        "HCR-DIAG-001": 0, "HCR-DIAG-002": 40, "HCR-MED-001": 0,
    }
    assert products[0]["id"] == existing_product["id"]
    orders = client.get("/inventory/orders", headers=headers).json()
    assert all(order["user_uuid"] == inventory_user_uuid(user) for order in orders)
