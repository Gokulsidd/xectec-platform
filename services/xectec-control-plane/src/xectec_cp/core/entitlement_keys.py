"""Asymmetric Ed25519 (EdDSA) key manager and JWKS publisher for offline workspace verification."""

from __future__ import annotations

import base64
import hashlib
import hmac
from datetime import timedelta
from functools import lru_cache
from typing import Any

import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)

from xectec_cp.core.config import get_settings
from xectec_cp.core.db import utcnow


def _b64url(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


@lru_cache(maxsize=1)
def _load_ed25519_keypair() -> tuple[str, Ed25519PrivateKey, Ed25519PublicKey]:
    settings = get_settings()
    pem = settings.entitlement_signing_private_key_pem.strip()
    if pem:
        private_key = serialization.load_pem_private_key(
            pem.replace("\\n", "\n").encode("utf-8"),
            password=None,
        )
        if not isinstance(private_key, Ed25519PrivateKey):
            raise ValueError("ENTITLEMENT_SIGNING_PRIVATE_KEY_PEM must be an Ed25519 private key.")
    else:
        # Deterministic dev/test keypair derived from BRIDGE_HMAC_SECRET so uvicorn --reload
        # and xectec-worker share the exact same Ed25519 key (production blocks empty PEM in config.py).
        seed = hmac.new(
            settings.bridge_hmac_secret.encode("utf-8"),
            b"xectec-dev-ed25519-keypair-v1",
            hashlib.sha256,
        ).digest()
        private_key = Ed25519PrivateKey.from_private_bytes(seed)
    return settings.entitlement_signing_kid, private_key, private_key.public_key()


def reset_keypair_cache() -> None:
    _load_ed25519_keypair.cache_clear()


def get_public_jwks() -> dict[str, Any]:
    """Return RFC 7517 JWK Set containing the active Ed25519 public key."""
    kid, _, public_key = _load_ed25519_keypair()
    raw_pub = public_key.public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    )
    return {
        "keys": [
            {
                "kty": "OKP",
                "crv": "Ed25519",
                "alg": "EdDSA",
                "use": "sig",
                "kid": kid,
                "x": _b64url(raw_pub),
            }
        ]
    }


def sign_entitlement_jwt(claims: dict[str, Any], ttl_seconds: int | None = None) -> tuple[str, int, int]:
    """Sign tenant entitlement claims with Ed25519 and return (jwt, iat, exp)."""
    settings = get_settings()
    kid, private_key, _ = _load_ed25519_keypair()
    now = utcnow()
    ttl = ttl_seconds or settings.entitlement_token_ttl_seconds
    iat = int(now.timestamp())
    exp = int((now + timedelta(seconds=ttl)).timestamp())

    payload = {
        **claims,
        "iss": settings.app_name,
        "iat": iat,
        "exp": exp,
    }
    token = jwt.encode(
        payload,
        private_key,
        algorithm="EdDSA",
        headers={"kid": kid, "typ": "JWT"},
    )
    return token, iat, exp


def verify_entitlement_jwt(token: str) -> dict[str, Any]:
    """Verify an Ed25519 entitlement JWT locally using the active public key."""
    settings = get_settings()
    _, _, public_key = _load_ed25519_keypair()
    return jwt.decode(
        token,
        public_key,
        algorithms=["EdDSA"],
        issuer=settings.app_name,
    )
