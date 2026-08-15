import { optionalEnv, sendJson, setSecurityHeaders } from "../runtime/http.mjs";

export default async function handler(request, response) {
  setSecurityHeaders(response);
  if (request.method !== "GET") return sendJson(response, 405, { ok: false, error: "method_not_allowed" });
  const trackingEnabled = optionalEnv("PRIVACY_NOTICE_READY_V1") === "true";
  return sendJson(response, 200, {
    tracking_enabled: trackingEnabled,
    pixel_id: trackingEnabled ? optionalEnv("META_PIXEL_ID_V1") : "",
    consent_version: optionalEnv("CONSENT_VERSION_V1", "v1"),
  });
}
