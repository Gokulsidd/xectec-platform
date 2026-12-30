/**
 * Dual-mode basePath helper for xectec-portal.
 *
 * - Root / Docker / Local Dev mode: NEXT_PUBLIC_BASE_PATH_URL is unset -> APP_BASE_PATH === ""
 * - IIS Default Web Site sub-application mode: NEXT_PUBLIC_BASE_PATH_URL="/XecTecPortal"
 */
function normalizeBasePath(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim().replace(/\/+$/, "");
  if (!trimmed || trimmed === "/") return "";
  return trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
}

export const APP_BASE_PATH = normalizeBasePath(
  process.env.NEXT_PUBLIC_BASE_PATH_URL
);

export const IS_SUBPATH_MODE = APP_BASE_PATH.length > 0;

/**
 * Prefixes an app-relative path with APP_BASE_PATH when running under an IIS sub-application.
 */
export function withBasePath(path: string): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  if (!APP_BASE_PATH) return clean;
  if (clean === APP_BASE_PATH || clean.startsWith(`${APP_BASE_PATH}/`)) {
    return clean;
  }
  return `${APP_BASE_PATH}${clean}`;
}

/**
 * Builds a client-callable API route path under the active basePath.
 * When sub-path mode is active (trailingSlash: true for IIS), appends a trailing slash
 * before any query string so POST/PATCH/DELETE/FormData calls never incur a 308 redirect.
 */
export function withApiPath(path: string): string {
  const [pathname, query] = path.split("?", 2);
  const prefixed = withBasePath(pathname);
  const finalPath =
    IS_SUBPATH_MODE && !prefixed.endsWith("/") ? `${prefixed}/` : prefixed;
  return query ? `${finalPath}?${query}` : finalPath;
}
