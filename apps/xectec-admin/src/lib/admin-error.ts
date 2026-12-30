export class AdminApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly title: string;
  readonly fieldErrors: Record<string, string[]>;

  constructor(params: {
    status: number;
    code: string;
    title: string;
    message: string;
    fieldErrors?: Record<string, string[]>;
  }) {
    super(params.message);
    this.name = "AdminApiError";
    this.status = params.status;
    this.code = params.code;
    this.title = params.title;
    this.fieldErrors = params.fieldErrors ?? {};
  }
}

export function normalizeAdminError(status: number, body: unknown): AdminApiError {
  if (body && typeof body === "object") {
    const obj = body as Record<string, unknown>;
    const detail =
      typeof obj.detail === "string"
        ? obj.detail
        : typeof obj.message === "string"
          ? obj.message
          : fallbackMsg(status);
    const title = typeof obj.title === "string" ? obj.title : "Request Error";
    const code = typeof obj.code === "string" ? obj.code : `http_${status}`;
    const fieldErrors: Record<string, string[]> = {};
    if (obj.errors && typeof obj.errors === "object" && !Array.isArray(obj.errors)) {
      for (const [k, v] of Object.entries(obj.errors as Record<string, unknown>)) {
        if (Array.isArray(v)) fieldErrors[k] = v.map(String);
      }
    }
    return new AdminApiError({ status, code, title, message: detail, fieldErrors });
  }
  return new AdminApiError({
    status,
    code: `http_${status}`,
    title: "Request Error",
    message: fallbackMsg(status),
  });
}

function fallbackMsg(status: number): string {
  if (status === 0) return "Cannot reach Control Plane API. Check network/server.";
  if (status === 401) return "Admin session expired. Please sign in again.";
  if (status === 403) return "Your staff role is not authorized for this action.";
  if (status === 404) return "Record not found.";
  if (status === 409) return "Concurrent conflict or duplicate reference detected.";
  if (status === 422) return "Validation error. Check the form values.";
  return "Unexpected server error.";
}

export function getAdminErrorMessage(err: unknown): string {
  if (err instanceof AdminApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "An unexpected error occurred.";
}
