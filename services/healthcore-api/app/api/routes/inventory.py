"""Authenticated endpoints for the HealthCore inventory."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session

from app.api.deps import CurrentUser, get_current_user
from app.db.supabase import get_db
from app.schemas.inventory import (
    InventoryOrder,
    MedicalSupplyCreate,
    MedicalSupplyRead,
    SupplyConsumptionCreate,
    SupplyConsumptionRead,
    SupplyDeliveryCreate,
    SupplyDeliveryRead,
)
from app.services import inventory_service as service


router = APIRouter(prefix="/inventory", tags=["inventory"], dependencies=[Depends(get_current_user)])
InventorySession = Annotated[Session, Depends(get_db)]


@router.get("/products", response_model=list[MedicalSupplyRead])
def list_products(session: InventorySession) -> list[MedicalSupplyRead]:
    return service.list_supplies(session)


@router.post("/products", response_model=MedicalSupplyRead, status_code=201)
def create_product(payload: MedicalSupplyCreate, session: InventorySession) -> MedicalSupplyRead:
    try:
        return service.create_supply(session, payload)
    except service.DuplicateSupply as exc:
        raise HTTPException(409, str(exc)) from None


@router.get("/products/{id}", response_model=MedicalSupplyRead)
def get_product(id: int, session: InventorySession) -> MedicalSupplyRead:
    try:
        return service.get_supply(session, id)
    except service.SupplyNotFound as exc:
        raise HTTPException(404, str(exc)) from None


@router.post("/orders/inbound", response_model=SupplyDeliveryRead, status_code=201)
def create_inbound_order(
    payload: SupplyDeliveryCreate, session: InventorySession, user: CurrentUser,
) -> SupplyDeliveryRead:
    try:
        return service.create_delivery(session, payload, user)
    except service.SupplyNotFound as exc:
        raise HTTPException(404, str(exc)) from None


@router.post("/orders/outbound", response_model=SupplyConsumptionRead, status_code=201)
def create_outbound_order(
    payload: SupplyConsumptionCreate, session: InventorySession, user: CurrentUser,
) -> SupplyConsumptionRead:
    try:
        return service.create_consumption(session, payload, user)
    except service.SupplyNotFound as exc:
        raise HTTPException(404, str(exc)) from None
    except service.InsufficientStock as exc:
        raise HTTPException(400, str(exc)) from None


@router.get("/orders", response_model=list[InventoryOrder])
def list_orders(session: InventorySession) -> list[InventoryOrder]:
    return service.list_orders(session)
