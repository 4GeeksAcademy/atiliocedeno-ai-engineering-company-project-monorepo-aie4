"""Request and response contracts for the HealthCore inventory API."""

from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints


NonEmptyText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
PositiveInteger = Annotated[int, Field(strict=True, gt=0, le=2_147_483_647)]
ClinicId = Annotated[int, Field(strict=True, ge=1, le=12)]
ConsumptionType = Literal["clinical_use", "expiry_waste"]


class MedicalSupplyFields(BaseModel):
    name: NonEmptyText
    sku: NonEmptyText
    category: Literal["ppe", "wound_care", "diagnostics", "medications", "consumables"]
    unit: Literal["box", "unit", "pack", "vial"]
    country: Literal["US", "UK"]


class MedicalSupplyCreate(MedicalSupplyFields):
    model_config = ConfigDict(extra="forbid")


class MedicalSupplySummary(MedicalSupplyFields):
    model_config = ConfigDict(from_attributes=True)
    id: int


class MedicalSupplyRead(MedicalSupplySummary):
    current_stock: int


class SupplyMovementCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    supply_id: PositiveInteger
    quantity: PositiveInteger
    clinic_id: ClinicId


class SupplyDeliveryCreate(SupplyMovementCreate):
    vendor_name: NonEmptyText


class SupplyConsumptionCreate(SupplyMovementCreate):
    consumption_type: ConsumptionType


class SupplyMovementRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    supply_id: int
    quantity: int
    clinic_id: int
    created_at: datetime
    user_uuid: str


class SupplyDeliveryRead(SupplyMovementRead):
    vendor_name: str


class SupplyConsumptionRead(SupplyMovementRead):
    consumption_type: ConsumptionType


class InventoryInboundOrder(SupplyDeliveryRead):
    type: Literal["inbound"] = "inbound"
    supply: MedicalSupplySummary


class InventoryOutboundOrder(SupplyConsumptionRead):
    type: Literal["outbound"] = "outbound"
    supply: MedicalSupplySummary


InventoryOrder = Annotated[InventoryInboundOrder | InventoryOutboundOrder, Field(discriminator="type")]
