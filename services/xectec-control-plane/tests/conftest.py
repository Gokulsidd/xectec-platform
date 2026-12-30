from __future__ import annotations

import os
import tempfile

import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

os.environ["APP_ENV"] = "test"
os.environ["AUTH_ECHO_DEV_OTP"] = "true"
os.environ["AUTH_ALLOW_DEV_MS_SIMULATOR"] = "true"
os.environ["COOKIE_SECURE"] = "false"
os.environ["UPLOAD_DIR"] = tempfile.mkdtemp(prefix="xectec_test_uploads_")

# Ensure all models are registered
import xectec_cp.modules.app_nodes.models  # noqa: F401
import xectec_cp.modules.billing.models  # noqa: F401
import xectec_cp.modules.catalog.models  # noqa: F401
import xectec_cp.modules.entitlements.models  # noqa: F401
import xectec_cp.modules.governance.models  # noqa: F401
import xectec_cp.modules.identity.models  # noqa: F401
import xectec_cp.modules.subscriptions.models  # noqa: F401
import xectec_cp.modules.tenants.models  # noqa: F401
import xectec_cp.modules.workspace_bridge.models  # noqa: F401
from xectec_cp.core.config import get_settings
from xectec_cp.core.db import Base, get_db
from xectec_cp.main import create_app
from xectec_cp.modules.catalog.seed_data import seed_phase1_data


@pytest_asyncio.fixture
async def db_session() -> AsyncSession:
    get_settings.cache_clear()
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", future=True)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(
        bind=engine, class_=AsyncSession, expire_on_commit=False
    )
    async with session_factory() as session:
        await seed_phase1_data(session)
        yield session

    await engine.dispose()


@pytest_asyncio.fixture
async def client(db_session: AsyncSession) -> AsyncClient:
    app = create_app()

    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac
