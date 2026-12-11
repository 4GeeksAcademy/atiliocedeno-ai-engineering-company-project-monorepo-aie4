"""SQLModel tables for HealthCore medical supplies and stock movements."""

from datetime import datetime, timezone

from sqlmodel import CheckConstraint, DateTime, Field, SQLModel


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class MedicalSupply(SQLModel, table=True):
    __tablename__ = "medical_supply"
    __table_args__ = (
        CheckConstraint("category IN ('ppe', 'wound_care', 'diagnostics', 'medications', 'consumables')", name="supply_category_valid"),
        CheckConstraint("unit IN ('box', 'unit', 'pack', 'vial')", name="supply_unit_valid"),
        CheckConstraint("country IN ('US', 'UK')", name="supply_country_valid"),
    )

    id: int | None = Field(default=None, primary_key=True)
    name: str
    sku: str = Field(unique=True)
    category: str
    unit: str
    country: str


class SupplyDelivery(SQLModel, table=True):
    __tablename__ = "supply_delivery"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="delivery_quantity_positive"),
        CheckConstraint("clinic_id BETWEEN 1 AND 12", name="delivery_clinic_range"),
    )

    id: int | None = Field(default=None, primary_key=True)
    supply_id: int = Field(foreign_key="medical_supply.id", index=True)
    quantity: int
    vendor_name: str
    clinic_id: int
    created_at: datetime = Field(default_factory=utc_now, sa_type=DateTime(timezone=True))
    user_uuid: str


class SupplyConsumption(SQLModel, table=True):
    __tablename__ = "supply_consumption"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="consumption_quantity_positive"),
        CheckConstraint("clinic_id BETWEEN 1 AND 12", name="consumption_clinic_range"),
        CheckConstraint("consumption_type IN ('clinical_use', 'expiry_waste')", name="consumption_type_valid"),
    )

    id: int | None = Field(default=None, primary_key=True)
    supply_id: int = Field(foreign_key="medical_supply.id", index=True)
    quantity: int
    consumption_type: str
    clinic_id: int
    created_at: datetime = Field(default_factory=utc_now, sa_type=DateTime(timezone=True))
    user_uuid: str
