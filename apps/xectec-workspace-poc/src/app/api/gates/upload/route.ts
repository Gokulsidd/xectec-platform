import { NextResponse } from "next/server";
import { evaluateWorkspaceGates } from "@/lib/enforcement-gates";
import { readWorkspaceSession } from "@/lib/session";
import {
  addSimulatedUpload,
  deleteSimulatedUpload,
  ensureUsageRecord,
  recordApiActivity,
} from "@/lib/workspace-store";

interface UploadPayload {
  fileName: string;
  sizeGb: number;
}

export async function POST(request: Request) {
  const start = Date.now();
  const session = await readWorkspaceSession();
  if (!session) {
    return NextResponse.json(
      { code: "unauthenticated", title: "Sign In Required", detail: "Sign in via Microsoft /common first." },
      { status: 401 }
    );
  }

  let body: UploadPayload;
  try {
    body = (await request.json()) as UploadPayload;
  } catch {
    return NextResponse.json(
      { code: "invalid_json", detail: "Body must be valid JSON." },
      { status: 400 }
    );
  }

  const fileName = (body.fileName || "Document.pdf").trim().slice(0, 140);
  const sizeGb = Number(body.sizeGb);
  if (!Number.isFinite(sizeGb) || sizeGb <= 0 || sizeGb > 5000) {
    return NextResponse.json(
      { code: "invalid_size", detail: "Simulated file size must be between 0.1 GB and 5,000 GB." },
      { status: 422 }
    );
  }

  const uploadBytes = Math.round(sizeGb * 1024 ** 3);
  const gate = await evaluateWorkspaceGates({
    workspaceId: session.workspaceId,
    userId: session.userId,
    requireWrite: true,
    uploadBytes,
  });

  if (!gate.allowed) {
    recordApiActivity({
      direction: "browser->node",
      method: "POST",
      path: "/api/gates/upload",
      statusCode: gate.httpStatus,
      durationMs: Math.max(1, Date.now() - start),
      summary: `Blocked upload '${fileName}' (${sizeGb} GB) at ${gate.gate}: ${gate.title}`,
      detail: gate.code,
    });
    return NextResponse.json(
      {
        allowed: false,
        gate: gate.gate,
        code: gate.code,
        title: gate.title,
        detail: gate.detail,
        billingUrl: gate.billingUrl,
        meta: gate.meta,
      },
      { status: gate.httpStatus }
    );
  }

  const { file, usage } = addSimulatedUpload(
    session.workspaceId,
    fileName,
    uploadBytes,
    session.email
  );
  const storagePct = Math.min(
    999,
    Math.round((usage.storageUsedBytes / Math.max(1, gate.tenant.storageQuotaBytes)) * 100)
  );

  recordApiActivity({
    direction: "browser->node",
    method: "POST",
    path: "/api/gates/upload",
    statusCode: 201,
    durationMs: Math.max(1, Date.now() - start),
    summary: `All 4 Gates passed — uploaded '${fileName}' (${sizeGb} GB, storage ${storagePct}%)`,
    detail: `offlineEd25519=${gate.verifiedOffline}`,
  });

  return NextResponse.json(
    {
      allowed: true,
      gate: "ALL_4_GATES_PASSED",
      file,
      usage,
      storagePct,
      storageQuotaBytes: gate.tenant.storageQuotaBytes,
      verifiedOffline: gate.verifiedOffline,
      jwksCacheHit: gate.jwksCacheHit,
    },
    { status: 201 }
  );
}

export async function DELETE(request: Request) {
  const start = Date.now();
  const session = await readWorkspaceSession();
  if (!session) {
    return NextResponse.json(
      { code: "unauthenticated", detail: "Sign in first." },
      { status: 401 }
    );
  }

  const gate = await evaluateWorkspaceGates({
    workspaceId: session.workspaceId,
    userId: session.userId,
    requireWrite: true,
  });

  if (!gate.allowed) {
    recordApiActivity({
      direction: "browser->node",
      method: "DELETE",
      path: "/api/gates/upload",
      statusCode: gate.httpStatus,
      durationMs: Math.max(1, Date.now() - start),
      summary: `Blocked file delete at ${gate.gate}: ${gate.title}`,
      detail: gate.code,
    });
    return NextResponse.json(
      {
        allowed: false,
        gate: gate.gate,
        code: gate.code,
        title: gate.title,
        detail: gate.detail,
        billingUrl: gate.billingUrl,
      },
      { status: gate.httpStatus }
    );
  }

  const url = new URL(request.url);
  const fileId = url.searchParams.get("fileId");
  const usage = fileId
    ? deleteSimulatedUpload(session.workspaceId, fileId)
    : ensureUsageRecord(session.workspaceId);

  recordApiActivity({
    direction: "browser->node",
    method: "DELETE",
    path: "/api/gates/upload",
    statusCode: 200,
    durationMs: Math.max(1, Date.now() - start),
    summary: `Deleted simulated file (remaining files: ${usage.fileCount})`,
  });

  return NextResponse.json({ allowed: true, usage });
}
