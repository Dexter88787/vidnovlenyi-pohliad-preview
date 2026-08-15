import { safeText } from "./security.mjs";

export const requiredEnv = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`missing_env:${name}`);
  return value;
};

export const optionalEnv = (name, fallback = "") => process.env[name] || fallback;

export const requestOrigin = (request) => {
  const forwarded = request.headers?.["x-forwarded-host"] || request.headers?.host || "";
  return forwarded ? `https://${forwarded}` : "";
};

export const clientIp = (request) => String(request.headers?.["x-forwarded-for"] || "")
  .split(",")[0]
  .trim()
  .slice(0, 64);

export const userAgent = (request) => safeText(request.headers?.["user-agent"], 512);

export const readJson = async (request, maxBytes = 16_384) => {
  if (request.body && typeof request.body === "object") return request.body;
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBytes) throw new Error("payload_too_large");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new Error("invalid_json");
  }
};

export const setSecurityHeaders = (response) => {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
};

export const sendJson = (response, status, body) => {
  setSecurityHeaders(response);
  response.status(status).json(body);
};

export const allowSameOrigin = (request) => {
  const configured = optionalEnv("PUBLIC_SITE_ORIGIN_V1").replace(/\/$/, "");
  const origin = String(request.headers?.origin || "").replace(/\/$/, "");
  if (!configured || !origin) return true;
  return origin === configured;
};

export const methodAllowed = (request, response, method) => {
  if (request.method === method) return true;
  response.setHeader("Allow", method);
  sendJson(response, 405, { ok: false, error: "method_not_allowed" });
  return false;
};
