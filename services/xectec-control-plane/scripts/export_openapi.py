"""Exports the live OpenAPI 3.1 contract to docs/openapi.json."""

from __future__ import annotations

import json
from pathlib import Path

from xectec_cp.main import create_app


def main() -> None:
    app = create_app()
    schema = app.openapi()
    out_path = Path(__file__).resolve().parent.parent / "docs" / "openapi.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(schema, indent=2), encoding="utf-8")
    print(f"Exported OpenAPI schema ({len(schema.get('paths', {}))} paths) -> {out_path}")


if __name__ == "__main__":
    main()
