import { NextRequest, NextResponse } from "next/server";
import { getServerNodeConfig } from "@/lib/node-config";
import { recordApiActivity } from "@/lib/workspace-store";

const ALLOWED_PREFIXES = [
  "api/v1/public/",
  "api/v1/auth/",
  "api/v1/console/",
  "api/v1/billing/",
];

const FORWARD_HEADERS = [
  "content-type",
  "accept",
  "cookie",
  "idempotency-key",
  "x-requested-with",
];

function isSafePath(segments: string[]): string | null {
  if (segments.length === 0) return null;
  for (const seg of segments) {
    if (!seg || seg === "." || seg === ".." || /[\r\n\0\\]/.test(seg)) {
      return null;
    }
  }
  const joined = segments.join("/");
  if (!ALLOWED_PREFIXES.some((prefix) => joined.startsWith(prefix))) {
    return null;
  }
  return joined;
}

async function handleProxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  const { path } = await context.params;
  const safePath = isSafePath(path);
  if (!safePath) {
    return NextResponse.json(
      { code: "proxy_path_blocked", detail: "Requested Control Plane path is not permitted from Workspace Settings." },
      { status: 403 }
    );
  }

  const { controlPlaneUrl } = getServerNodeConfig();
  const targetUrl = new URL(`${controlPlaneUrl}/${safePath}`);
  request.nextUrl.searchParams.forEach((v, k) => {
    targetUrl.searchParams.append(k, v);
  });

  const headers = new Headers();
  for (const h of FORWARD_HEADERS) {
    const val = request.headers.get(h);
    if (val) headers.set(h, val);
  }

  const hasBody = !["GET", "HEAD"].includes(request.method.toUpperCase());
  const start = Date.now();
  let upstream: Response;
  try {
    upstream = await fetch(targetUrl.toString(), {
      method: request.method,
      headers,
      body: hasBody ? await request.arrayBuffer() : undefined,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    recordApiActivity({
      direction: "node->cp",
      method: request.method,
      path: `/${safePath}`,
      statusCode: 502,
      durationMs: Math.max(1, Date.now() - start),
      summary: `Embedded Settings proxy failed — Control Plane unreachable`,
    });
    return NextResponse.json(
      { code: "upstream_unavailable", detail: "Control Plane API is temporarily unavailable." },
      { status: 502 }
    );
  }

  recordApiActivity({
    direction: "node->cp",
    method: request.method,
    path: `/${safePath}`,
    statusCode: upstream.status,
    durationMs: Math.max(1, Date.now() - start),
    summary: `Embedded Settings BFF forwarded ${request.method} /${safePath} to Control Plane`,
  });

  const resHeaders = new Headers();
  const contentType = upstream.headers.get("content-type");
  if (contentType) resHeaders.set("content-type", contentType);
  resHeaders.set("Cache-Control", "no-store, no-cache, must-revalidate");

  const getSetCookie = (upstream.headers as Headers & { getSetCookie?: () => string[] })
    .getSetCookie;
  if (typeof getSetCookie === "function") {
    for (const cookie of getSetCookie.call(upstream.headers)) {
      resHeaders.append("set-cookie", cookie);
    }
  } else {
    const single = upstream.headers.get("set-cookie");
    if (single) resHeaders.append("set-cookie", single);
  }

  const payload = await upstream.arrayBuffer();
  return new NextResponse(payload, {
    status: upstream.status,
    headers: resHeaders,
  });
}

export const GET = handleProxy;
export const POST = handleProxy;
export const PUT = handleProxy;
export const PATCH = handleProxy;
export const DELETE = handleProxy;
