export function caseReturnTo(value: string | string[] | undefined) {
  if (typeof value !== "string" || value.length > 2_048 || !value.startsWith("/quan-ly/ho-so")) return undefined;
  const url = URL.parse(value, "http://localhost");
  if (url?.origin !== "http://localhost" || !/^\/quan-ly\/ho-so(?:\/[a-f0-9-]{36})?$/i.test(url.pathname)) return undefined;
  return url.pathname + url.search;
}
