const loopbackAuthority = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::[0-9]{1,5})?$/i;
export const usernamePattern = /^[a-z0-9][a-z0-9._-]{0,63}$/;
export const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function mutationOrigin(request: Request, configuredOrigin = process.env.AUTH_ORIGIN) {
  const writtenOrigin = request.headers.get("origin");
  if (configuredOrigin) {
    const configured = URL.parse(configuredOrigin);
    if (configured?.origin !== configuredOrigin || writtenOrigin !== configuredOrigin) return null;
    return configured.protocol === "https:" ||
      (configured.protocol === "http:" && loopbackAuthority.test(configured.host)) ? configured : null;
  }

  const internal = URL.parse(request.url);
  if (internal?.protocol !== "http:") return null;
  // Next can reconstruct request.url with a local hostname different from the
  // browser's authority. Honor only a strictly validated loopback Host here.
  const authority = request.headers.get("host") ?? internal.host;
  if (!loopbackAuthority.test(authority)) return null;
  const local = URL.parse("http://" + authority);
  return local?.origin === writtenOrigin ? local : null;
}

export async function readCredentials(request: Request) {
  const mediaType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (mediaType !== "application/json" || !request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let body = "";
  let length = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > 4096) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(chunk.value, { stream: true });
    }
    const input: unknown = JSON.parse(body + decoder.decode());
    if (!input || typeof input !== "object" || !("username" in input) || !("password" in input) ||
        typeof input.username !== "string" || typeof input.password !== "string") return null;
    const username = input.username.trim().toLowerCase();
    const password = input.password;
    if (!usernamePattern.test(username) || !password || Buffer.byteLength(password, "utf8") > 512) return null;
    return { username, password };
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
