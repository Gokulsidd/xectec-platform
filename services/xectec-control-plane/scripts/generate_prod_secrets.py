"""Generate production-grade secrets and an Ed25519 PEM private key for .env.prod."""

from __future__ import annotations

import secrets

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey


def main() -> None:
    private_key = Ed25519PrivateKey.generate()
    pem_str = private_key.private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    ).decode("utf-8").strip()
    escaped_pem = pem_str.replace("\n", "\\n")

    print("# Generated XecTec Production Secrets (store in secret manager / .env.prod, NEVER commit)")
    print(f"POSTGRES_PASSWORD={secrets.token_urlsafe(32)}")
    print(f"REDIS_PASSWORD={secrets.token_urlsafe(32)}")
    print(f"JWT_CUSTOMER_SECRET={secrets.token_hex(48)}")
    print(f"JWT_ADMIN_SECRET={secrets.token_hex(48)}")
    print(f"OTP_HMAC_SECRET={secrets.token_hex(48)}")
    print(f"BRIDGE_HMAC_SECRET={secrets.token_hex(48)}")
    print(f"WORKSPACE_SESSION_SECRET={secrets.token_hex(48)}")
    print('ENTITLEMENT_SIGNING_KID=xectec-ed25519-2026-01')
    print(f'ENTITLEMENT_SIGNING_PRIVATE_KEY_PEM="{escaped_pem}"')


if __name__ == "__main__":
    main()
