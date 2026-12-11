"""Stock aggregates, row locks, and order queries for the inventory."""

from sqlmodel import Session, col, func, select

from app.models.inventory import MedicalSupply, SupplyConsumption, SupplyDelivery


def supply_stock_rows(session: Session, supply_id: int | None = None):
    deliveries = select(SupplyDelivery.supply_id, func.sum(SupplyDelivery.quantity).label("quantity"))
    consumptions = select(SupplyConsumption.supply_id, func.sum(SupplyConsumption.quantity).label("quantity"))
    if supply_id is not None:
        deliveries = deliveries.where(SupplyDelivery.supply_id == supply_id)
        consumptions = consumptions.where(SupplyConsumption.supply_id == supply_id)

    incoming = deliveries.group_by(SupplyDelivery.supply_id).subquery()
    outgoing = consumptions.group_by(SupplyConsumption.supply_id).subquery()
    stock = func.coalesce(incoming.c.quantity, 0) - func.coalesce(outgoing.c.quantity, 0)
    statement = (
        select(MedicalSupply, stock)
        .outerjoin(incoming, incoming.c.supply_id == MedicalSupply.id)
        .outerjoin(outgoing, outgoing.c.supply_id == MedicalSupply.id)
    )
    if supply_id is not None:
        statement = statement.where(MedicalSupply.id == supply_id)
    return session.exec(statement.order_by(col(MedicalSupply.id))).all()


def lock_supply(session: Session, supply_id: int) -> MedicalSupply | None:
    return session.exec(
        select(MedicalSupply).where(MedicalSupply.id == supply_id).with_for_update()
    ).one_or_none()


def add_record(session: Session, record: MedicalSupply | SupplyDelivery | SupplyConsumption) -> None:
    session.add(record)
    session.flush()


def delivery_rows(session: Session):
    return session.exec(
        select(SupplyDelivery, MedicalSupply).join(MedicalSupply)
    ).all()


def consumption_rows(session: Session):
    return session.exec(
        select(SupplyConsumption, MedicalSupply).join(MedicalSupply)
    ).all()
