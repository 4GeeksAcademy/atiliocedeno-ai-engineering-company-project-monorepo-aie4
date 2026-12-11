"""Inventory rules and transactions over the SQLModel repository."""

from datetime import timezone
from uuid import NAMESPACE_URL, uuid5

from psycopg2.errors import UniqueViolation
from sqlmodel import Session

from app.models.inventory import MedicalSupply, SupplyConsumption, SupplyDelivery
from app.models.user import User
from app.repositories import inventory_repository as repository
from app.schemas.inventory import (
    InventoryInboundOrder,
    InventoryOrder,
    InventoryOutboundOrder,
    MedicalSupplyCreate,
    MedicalSupplyRead,
    MedicalSupplySummary,
    SupplyConsumptionCreate,
    SupplyConsumptionRead,
    SupplyDeliveryCreate,
    SupplyDeliveryRead,
)


class SupplyNotFound(Exception):
    def __init__(self, supply_id: int) -> None:
        super().__init__(f"Medical supply {supply_id} not found.")


class InsufficientStock(Exception):
    def __init__(self, name: str, available: int, quantity: int) -> None:
        super().__init__(f"Insufficient stock for supply '{name}'. Available: {available}, requested: {quantity}.")


class DuplicateSupply(Exception):
    pass


def inventory_user_uuid(user: User) -> str:
    if user.id is None:
        raise ValueError("Inventory movements require a persisted TinyDB user.")
    created_at = user.created_at
    if created_at.tzinfo is None:
        created_at = created_at.replace(tzinfo=timezone.utc)
    identity = f"healthcore:tinydb:user:{user.id}:{created_at.astimezone(timezone.utc).isoformat()}"
    return str(uuid5(NAMESPACE_URL, identity))


def list_supplies(session: Session) -> list[MedicalSupplyRead]:
    return [
        MedicalSupplyRead(**supply.model_dump(), current_stock=stock)
        for supply, stock in repository.supply_stock_rows(session)
    ]


def get_supply(session: Session, supply_id: int) -> MedicalSupplyRead:
    rows = repository.supply_stock_rows(session, supply_id)
    if not rows:
        raise SupplyNotFound(supply_id)
    supply, stock = rows[0]
    return MedicalSupplyRead(**supply.model_dump(), current_stock=stock)


def create_supply(session: Session, payload: MedicalSupplyCreate) -> MedicalSupplyRead:
    supply = MedicalSupply(**payload.model_dump())
    try:
        repository.add_record(session, supply)
        response = MedicalSupplyRead(**supply.model_dump(), current_stock=0)
        session.commit()
    except Exception as exc:
        session.rollback()
        if isinstance(getattr(exc, "orig", None), UniqueViolation):
            raise DuplicateSupply(f"SKU '{payload.sku}' already exists.") from None
        raise
    return response


def register_movement(session: Session, movement: SupplyDelivery | SupplyConsumption) -> None:
    # Hold the product lock until commit. Read committed makes the stock query
    # see any movements committed by a writer that previously held this lock.
    supply = repository.lock_supply(session, movement.supply_id)
    if supply is None:
        raise SupplyNotFound(movement.supply_id)
    if isinstance(movement, SupplyConsumption):
        _, available = repository.supply_stock_rows(session, movement.supply_id)[0]
        if movement.quantity > available:
            raise InsufficientStock(supply.name, available, movement.quantity)
    repository.add_record(session, movement)


def create_delivery(session: Session, payload: SupplyDeliveryCreate, user: User) -> SupplyDeliveryRead:
    movement = SupplyDelivery(**payload.model_dump(), user_uuid=inventory_user_uuid(user))
    register_movement(session, movement)
    response = SupplyDeliveryRead.model_validate(movement)
    session.commit()
    return response


def create_consumption(session: Session, payload: SupplyConsumptionCreate, user: User) -> SupplyConsumptionRead:
    movement = SupplyConsumption(**payload.model_dump(), user_uuid=inventory_user_uuid(user))
    register_movement(session, movement)
    response = SupplyConsumptionRead.model_validate(movement)
    session.commit()
    return response


def list_orders(session: Session) -> list[InventoryOrder]:
    orders: list[InventoryOrder] = [
        InventoryInboundOrder(**movement.model_dump(), supply=MedicalSupplySummary.model_validate(supply))
        for movement, supply in repository.delivery_rows(session)
    ]
    orders.extend(
        InventoryOutboundOrder(**movement.model_dump(), supply=MedicalSupplySummary.model_validate(supply))
        for movement, supply in repository.consumption_rows(session)
    )
    return sorted(orders, key=lambda order: (order.created_at, order.type, order.id), reverse=True)
