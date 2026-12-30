"""RFC 9457 Problem Details error model and FastAPI exception handlers."""

from __future__ import annotations

from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


class ProblemDetailError(Exception):
    def __init__(
        self,
        *,
        status_code: int,
        code: str,
        title: str,
        detail: str,
        errors: dict[str, list[str]] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.code = code
        self.title = title
        self.detail = detail
        self.errors = errors
        self.headers = headers or {}


def _build_problem_payload(
    *,
    request: Request,
    status_code: int,
    code: str,
    title: str,
    detail: str,
    errors: dict[str, list[str]] | None = None,
) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "type": f"https://errors.xectec.app/{code}",
        "code": code,
        "title": title,
        "status": status_code,
        "detail": detail,
        "instance": str(request.url.path),
        "requestId": getattr(request.state, "request_id", None),
    }
    if errors:
        payload["errors"] = errors
    return payload


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(ProblemDetailError)
    async def handle_problem_detail(
        request: Request, exc: ProblemDetailError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=_build_problem_payload(
                request=request,
                status_code=exc.status_code,
                code=exc.code,
                title=exc.title,
                detail=exc.detail,
                errors=exc.errors,
            ),
            media_type="application/problem+json",
            headers=exc.headers,
        )

    @app.exception_handler(HTTPException)
    async def handle_http_exception(
        request: Request, exc: HTTPException
    ) -> JSONResponse:
        return JSONResponse(
            status_code=exc.status_code,
            content=_build_problem_payload(
                request=request,
                status_code=exc.status_code,
                code=f"http_{exc.status_code}",
                title="Request Error",
                detail=str(exc.detail),
            ),
            media_type="application/problem+json",
            headers=dict(exc.headers or {}),
        )

    @app.exception_handler(RequestValidationError)
    async def handle_validation_error(
        request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        field_errors: dict[str, list[str]] = {}
        for err in exc.errors():
            loc = ".".join(str(p) for p in err.get("loc", []) if p != "body") or "request"
            field_errors.setdefault(loc, []).append(err.get("msg", "Invalid value"))
        return JSONResponse(
            status_code=422,
            content=_build_problem_payload(
                request=request,
                status_code=422,
                code="validation_error",
                title="Validation Failed",
                detail="One or more request fields failed validation.",
                errors=field_errors,
            ),
            media_type="application/problem+json",
        )
