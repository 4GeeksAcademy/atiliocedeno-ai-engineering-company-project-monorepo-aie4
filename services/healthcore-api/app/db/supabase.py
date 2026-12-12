"""PostgreSQL engine and request-scoped sessions for the inventory."""

from collections.abc import Iterator
from functools import cache
import os
from pathlib import Path

from dotenv import load_dotenv
from fastapi import HTTPException
from sqlmodel import Session, SQLModel, create_engine

from app.models import inventory as _inventory  # Register the inventory tables.


@cache
def get_engine():
    load_dotenv(Path(__file__).resolve().parents[2] / ".env")
    database_url = os.getenv("DATABASE_URL", "").strip()
    if not database_url:
        return None
    scheme, separator, address = database_url.partition("://")
    if not separator or scheme not in {"postgres", "postgresql", "postgresql+psycopg2"}:
        raise RuntimeError("DATABASE_URL must be a PostgreSQL connection URI.")
    try:
        return create_engine(
            f"postgresql+psycopg2://{address}",
            pool_pre_ping=True,
            hide_parameters=True,
            isolation_level="READ COMMITTED",
        )
    except Exception:
        raise RuntimeError("The inventory database configuration could not be loaded.") from None


def create_db_and_tables() -> None:
    engine = get_engine()
    if engine is not None:
        try:
            SQLModel.metadata.create_all(engine)
        except Exception:
            raise RuntimeError("Could not initialize the inventory database. Check the connection and permissions.") from None


def get_db() -> Iterator[Session]:
    engine = get_engine()
    if engine is None:
        raise HTTPException(status_code=503, detail="Inventory database is not configured.")
    with Session(engine) as session:
        yield session


get_session = get_db
