"""Load the HealthCore inventory demo using an existing TinyDB account."""

import argparse
from datetime import datetime, timedelta, timezone

from sqlmodel import Session, col, func, select

from app.db.supabase import create_db_and_tables, get_engine
from app.models.inventory import MedicalSupply, SupplyConsumption, SupplyDelivery
from app.models.user import User
from app.services.inventory_service import InsufficientStock, inventory_user_uuid, register_movement


SUPPLIES = (
    ("Guantes de nitrilo (caja de 100)", "HCR-PPE-001", "ppe", "box", "US"),
    ("Mascarilla quirúrgica (pack de 50)", "HCR-PPE-002", "ppe", "pack", "UK"),
    ("Apósito adhesivo para heridas", "HCR-WND-001", "wound_care", "box", "US"),
    ("Test rápido de estreptococo", "HCR-DIAG-001", "diagnostics", "unit", "US"),
    ("Tiras reactivas glucemia (50)", "HCR-DIAG-002", "diagnostics", "box", "UK"),
    ("Solución salina 0,9% 500ml", "HCR-MED-001", "medications", "vial", "US"),
)

DELIVERIES = (
    ("HCR-PPE-001", 100, 1, "MedLine Industries"),
    ("HCR-PPE-001", 50, 5, "Bound Tree Medical"),
    ("HCR-PPE-002", 80, 10, "Cardinal Health UK"),
    ("HCR-DIAG-002", 60, 11, "Cardinal Health UK"),
)

CONSUMPTIONS = (
    ("HCR-PPE-001", 30, 1, "clinical_use"),
    ("HCR-PPE-002", 5, 10, "expiry_waste"),
    ("HCR-DIAG-002", 20, 11, "clinical_use"),
)

SEED_TIME = datetime(2026, 1, 5, 9, tzinfo=timezone.utc)


def _movement_key(movement: SupplyDelivery | SupplyConsumption):
    detail = movement.vendor_name if isinstance(movement, SupplyDelivery) else movement.consumption_type
    return movement.supply_id, movement.quantity, movement.clinic_id, detail, movement.created_at


def seed_inventory(session: Session, user: User) -> tuple[int, int, int]:
    actor = inventory_user_uuid(user)
    # Serialize seed invocations in PostgreSQL for the HCR-0188 inventory demo.
    session.exec(select(func.pg_advisory_xact_lock(188, 5)))
    added_supplies = 0
    supplies = {
        supply.sku: supply
        for supply in session.exec(select(MedicalSupply).where(col(MedicalSupply.sku).in_(
            [row[1] for row in SUPPLIES]
        )))
    }
    for name, sku, category, unit, country in SUPPLIES:
        existing = supplies.get(sku)
        if existing is not None:
            if (existing.name, existing.category, existing.unit, existing.country) != (name, category, unit, country):
                raise ValueError(f"SKU {sku} exists with different catalog data.")
            continue
        supply = MedicalSupply(name=name, sku=sku, category=category, unit=unit, country=country)
        session.add(supply)
        supplies[sku] = supply
        added_supplies += 1
    session.flush()

    deliveries = [
        SupplyDelivery(
            supply_id=supplies[sku].id, quantity=quantity, clinic_id=clinic_id, vendor_name=vendor_name,
            created_at=SEED_TIME + timedelta(minutes=index), user_uuid=actor,
        )
        for index, (sku, quantity, clinic_id, vendor_name) in enumerate(DELIVERIES)
    ]
    consumptions = [
        SupplyConsumption(
            supply_id=supplies[sku].id, quantity=quantity, clinic_id=clinic_id, consumption_type=consumption_type,
            created_at=SEED_TIME + timedelta(hours=1, minutes=index), user_uuid=actor,
        )
        for index, (sku, quantity, clinic_id, consumption_type) in enumerate(CONSUMPTIONS)
    ]
    existing_deliveries = {
        _movement_key(row)
        for row in session.exec(select(SupplyDelivery).where(col(SupplyDelivery.created_at).in_(
            [row.created_at for row in deliveries]
        )))
    }
    existing_consumptions = {
        _movement_key(row)
        for row in session.exec(select(SupplyConsumption).where(col(SupplyConsumption.created_at).in_(
            [row.created_at for row in consumptions]
        )))
    }
    new_deliveries = [row for row in deliveries if _movement_key(row) not in existing_deliveries]
    new_consumptions = [row for row in consumptions if _movement_key(row) not in existing_consumptions]
    for movement in [*new_deliveries, *new_consumptions]:
        register_movement(session, movement)
    session.commit()
    return added_supplies, len(new_deliveries), len(new_consumptions)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--user-id", required=True, type=int, help="Existing active TinyDB account ID")
    args = parser.parse_args()
    try:
        engine = get_engine()
        if engine is None:
            parser.error("Set DATABASE_URL before seeding the inventory.")
        # get_engine loads the service environment before TinyDB opens its file.
        from app.repositories.user_repository import UserRepository

        user = UserRepository().get_by_id(args.user_id)
        if user is None or not user.is_active:
            parser.error("The specified active TinyDB account was not found.")
        create_db_and_tables()
        with Session(engine) as session:
            supplies, deliveries, consumptions = seed_inventory(session, user)
    except (ValueError, InsufficientStock) as exc:
        parser.exit(2, f"Inventory seed stopped: {exc}\n")
    except Exception:
        parser.exit(2, "Inventory seed failed. Check the database connection and permissions.\n")
    print(f"Added {supplies} supplies, {deliveries} deliveries, and {consumptions} consumptions.")


if __name__ == "__main__":
    main()
