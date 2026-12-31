# syntax=docker/dockerfile:1.7
FROM python:3.12-slim AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /build

RUN apt-get update && apt-get install -y --no-install-recommends build-essential \
    && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml ./
COPY src ./src
COPY alembic ./alembic
COPY alembic.ini ./
COPY scripts ./scripts

RUN python -m venv /opt/venv \
    && /opt/venv/bin/pip install --upgrade pip \
    && /opt/venv/bin/pip install .

FROM python:3.12-slim AS runner

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    APP_ENV=production

WORKDIR /app

RUN groupadd --system --gid 1001 xectec \
    && useradd --system --uid 1001 --gid xectec --home /app xectec \
    && mkdir -p /app/uploads \
    && chown xectec:xectec /app/uploads

COPY --from=builder --chown=xectec:xectec /opt/venv /opt/venv
COPY --from=builder --chown=xectec:xectec /build/src /app/src
COPY --from=builder --chown=xectec:xectec /build/alembic /app/alembic
COPY --from=builder --chown=xectec:xectec /build/alembic.ini /app/alembic.ini
COPY --from=builder --chown=xectec:xectec /build/scripts /app/scripts

USER xectec
EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health', timeout=3)" || exit 1

CMD ["sh", "-c", "alembic upgrade head && python scripts/seed.py && exec uvicorn xectec_cp.main:app --host 0.0.0.0 --port 8000 --workers 1 --proxy-headers --forwarded-allow-ips='*'"]
