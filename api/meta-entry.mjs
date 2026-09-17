import { methodAllowed, optionalEnv, requestOrigin, setSecurityHeaders } from "../runtime/http.mjs";
import { metaEntryCookie, verifyMetaEntryToken } from "../runtime/meta-entry.mjs";

const safeNext = (value) => {
  const next = String(value || "/");
  if (!next.startsWith("/") || next.startsWith("//") || /[\r\n]/.test(next)) return "/";
  return next;
};

export default async function handler(request, response) {
  if (!methodAllowed(request, response, "GET")) return;
  setSecurityHeaders(response);
  const origin = requestOrigin(request) || optionalEnv("PUBLIC_SITE_ORIGIN_V1");
  const url = new URL(request.url || "/api/meta-entry", origin || "https://invalid.local");
  const token = url.searchParams.get("token") || "";
  const verified = verifyMetaEntryToken(token, optionalEnv("META_ENTRY_TOKEN_SECRET_V1"));
  if (!verified) return response.status(400).send("Invalid or expired entry link");
  const next = new URL(safeNext(url.searchParams.get("next")), origin || "https://invalid.local");
  next.searchParams.set("meta_entry", "1");
  response.setHeader("Set-Cookie", metaEntryCookie(token, verified.expiresAt));
  response.setHeader("Referrer-Policy", "no-referrer");
  return response.redirect(302, `${next.pathname}${next.search}${next.hash}`);
}
