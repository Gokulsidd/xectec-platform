import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const FORWARD_REQUEST_HEADERS = [
  "accept",
  "content-type",
  "authorization",
  "cookie",
  "idempotency-key",
  "x-request-id",
  "x-requested-with",
];

function getControlPlaneOrigin(): string {
  const raw =
    process.env.CONTROL_PLANE_INTERNAL_URL ||
    process.env.CONTROL_PLANE_API_URL ||
    "http://localhost:8000";
  const parsed = new URL(raw);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Invalid CONTROL_PLANE_INTERNAL_URL");
  }
  return parsed.origin;
}

async function handleProxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
): Promise<NextResponse> {
  if (!ALLOWED_METHODS.has(request.method)) {
    return NextResponse.json({ detail: "Method not allowed" }, { status: 405 });
  }

  const { path: segments } = await context.params;
  if (
    !Array.isArray(segments) ||
    segments.some((seg) => !seg || seg === "." || seg === ".." || seg.includes("\\"))
  ) {
    return NextResponse.json({ detail: "Invalid API path" }, { status: 400 });
  }

  const targetPath = segments.map((s) => encodeURIComponent(s)).join("/");
  const upstreamUrl = new URL(
    `/${targetPath}${request.nextUrl.search}`,
    getControlPlaneOrigin()
  );

  const headers = new Headers();
  for (const name of FORWARD_REQUEST_HEADERS) {
    const val = request.headers.get(name);
    if (val) headers.set(name, val);
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const body = hasBody ? await request.arrayBuffer() : undefined;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);

  try {
    const upstream = await fetch(upstreamUrl, {
      method: request.method,
      headers,
      body,
      redirect: "manual",
      cache: "no-store",
      signal: controller.signal,
    });

    const responseHeaders = new Headers();
    for (const h of [
      "content-type",
      "content-disposition",
      "content-length",
      "x-content-type-options",
    ]) {
      const val = upstream.headers.get(h);
      if (val) responseHeaders.set(h, val);
    }
    responseHeaders.set("cache-control", "no-store, no-cache, must-revalidate");

    const setCookies =
      typeof upstream.headers.getSetCookie === "function"
        ? upstream.headers.getSetCookie()
        : [];
    for (const cookie of setCookies) {
      responseHeaders.append("set-cookie", cookie);
    }

    const payload = await upstream.arrayBuffer();
    return new NextResponse(payload, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    return NextResponse.json(
      {
        type: "about:blank",
        title: "Upstream Unavailable",
        status: 502,
        detail: "Control Plane service is currently unreachable.",
      },
      {
        status: 502,
        headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },
      }
    );
  } finally {
    clearTimeout(timeout);
  }
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PUT = handleProxy;
export const PATCH = handleProxy;
export const DELETE = handleProxy;
