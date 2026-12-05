// Build API endpoint URL from VITE_API_BASE_URL (or relative path when same-origin)
export function getApiEndpoint(path = "") {
  let base = (import.meta.env.VITE_API_BASE_URL || "").trim();
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  if (!base) return cleanPath;

  if (!/^https?:\/\//i.test(base)) {
    const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(base);
    base = (isLocal ? "http://" : "https://") + base;
  }

  base = base.replace(/\/+$/, "");
  return `${base}${cleanPath}`;
}
