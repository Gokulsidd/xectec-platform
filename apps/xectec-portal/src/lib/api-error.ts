export interface NormalizedApiError {
  status: number;
  code: string;
  title: string;
  message: string;
  fieldErrors: Record<string, string[]>;
  requestId?: string;
}

export class PortalApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly title: string;
  readonly fieldErrors: Record<string, string[]>;
  readonly requestId?: string;

  constructor(info: NormalizedApiError) {
    super(info.message);
    this.name = "PortalApiError";
    this.status = info.status;
    this.code = info.code;
    this.title = info.title;
    this.fieldErrors = info.fieldErrors;
    this.requestId = info.requestId;
  }
}

export function normalizeApiError(status: number, body: unknown): PortalApiError {
  if (body && typeof body === "object") {
    const obj = body as Record<string, unknown>;
    const detail =
      typeof obj.detail === "string"
        ? obj.detail
        : typeof obj.message === "string"
          ? obj.message
          : fallbackMessageForStatus(status);
    const title = typeof obj.title === "string" ? obj.title : "Request Error";
    const code = typeof obj.code === "string" ? obj.code : `http_${status}`;
    const fieldErrors: Record<string, string[]> = {};
    if (obj.errors && typeof obj.errors === "object" && !Array.isArray(obj.errors)) {
      for (const [k, v] of Object.entries(obj.errors as Record<string, unknown>)) {
        if (Array.isArray(v)) {
          fieldErrors[k] = v.map((x) => String(x));
        }
      }
    }
    return new PortalApiError({
      status,
      code,
      title,
      message: detail,
      fieldErrors,
      requestId: typeof obj.requestId === "string" ? obj.requestId : undefined,
    });
  }

  return new PortalApiError({
    status,
    code: `http_${status}`,
    title: "Request Error",
    message: fallbackMessageForStatus(status),
    fieldErrors: {},
  });
}

function fallbackMessageForStatus(status: number): string {
  if (status === 0) return "Unable to reach the server. Check your connection and retry.";
  if (status === 401) return "Your session has expired. Please sign in again.";
  if (status === 403) return "You do not have permission to perform this action.";
  if (status === 404) return "The requested resource could not be found.";
  if (status === 409) return "This action conflicts with the current record state.";
  if (status === 422) return "Please review the highlighted fields and try again.";
  if (status === 429) return "Too many requests. Please wait a moment and try again.";
  return "An unexpected server error occurred. Please try again shortly.";
}

export function getErrorMessage(err: unknown): string {
  if (err instanceof PortalApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "Something went wrong. Please try again.";
}
