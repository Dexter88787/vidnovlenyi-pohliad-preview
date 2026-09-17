import { createHmac, timingSafeEqual } from "node:crypto";

const TOKEN_VERSION = 1;
const TOKEN_SCOPE = "server-view-content";
const MAX_LIFETIME_SECONDS = 90 * 24 * 60 * 60;
const SOURCE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

const encode = (value) => Buffer.from(value).toString("base64url");
const sign = (payload, secret) => createHmac("sha256", secret)
  .update(`anna-meta-entry:v${TOKEN_VERSION}:${payload}`)
  .digest("base64url");

const validSecret = (secret) => {
  if (String(secret || "").length < 32) throw new Error("invalid_meta_entry_secret");
  return String(secret);
};

export const createMetaEntryToken = ({ source, expiresAt }, secret, now = Math.floor(Date.now() / 1000)) => {
  const normalizedSource = String(source || "").trim().toLowerCase();
  const expiry = Number(expiresAt);
  if (!SOURCE.test(normalizedSource)) throw new Error("invalid_meta_entry_source");
  if (!Number.isInteger(expiry) || expiry <= now || expiry > now + MAX_LIFETIME_SECONDS) {
    throw new Error("invalid_meta_entry_expiry");
  }
  const payload = encode(JSON.stringify({ v: TOKEN_VERSION, scope: TOKEN_SCOPE, source: normalizedSource, exp: expiry }));
  return `${payload}.${sign(payload, validSecret(secret))}`;
};

export const verifyMetaEntryToken = (token, secret, now = Math.floor(Date.now() / 1000)) => {
  try {
    const [payload, suppliedSignature, extra] = String(token || "").split(".");
    if (!payload || !suppliedSignature || extra) return null;
    const expectedSignature = sign(payload, validSecret(secret));
    const left = Buffer.from(suppliedSignature);
    const right = Buffer.from(expectedSignature);
    if (left.length !== right.length || !timingSafeEqual(left, right)) return null;
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (parsed.v !== TOKEN_VERSION || parsed.scope !== TOKEN_SCOPE || !SOURCE.test(String(parsed.source || ""))) return null;
    if (!Number.isInteger(parsed.exp) || parsed.exp <= now || parsed.exp > now + MAX_LIFETIME_SECONDS) return null;
    return { source: parsed.source, expiresAt: parsed.exp };
  } catch {
    return null;
  }
};

export const metaEntryCookie = (token, expiresAt, now = Math.floor(Date.now() / 1000)) => {
  const maxAge = Math.max(0, Math.min(MAX_LIFETIME_SECONDS, Number(expiresAt) - now));
  return `anna_meta_entry=${encodeURIComponent(token)}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Lax`;
};

export const metaEntryTokenFromCookie = (request) => {
  const cookies = String(request.headers?.cookie || "").split(";");
  const item = cookies.map((value) => value.trim()).find((value) => value.startsWith("anna_meta_entry="));
  if (!item) return "";
  try { return decodeURIComponent(item.slice("anna_meta_entry=".length)); }
  catch { return ""; }
};

export const hasMetaEntryConsent = (request, secret, now = Math.floor(Date.now() / 1000)) => (
  verifyMetaEntryToken(metaEntryTokenFromCookie(request), secret, now)
);
