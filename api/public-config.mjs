import { optionalEnv, sendJson, setSecurityHeaders } from "../runtime/http.mjs";

export default async function handler(request, response) {
  setSecurityHeaders(response);
  if (request.method !== "GET") return sendJson(response, 405, { ok: false, error: "method_not_allowed" });
  const pixelId = optionalEnv("META_PIXEL_ID_V1");
  return sendJson(response, 200, {
    tracking_enabled: Boolean(pixelId),
    pixel_id: pixelId,
    consent_version: optionalEnv("CONSENT_VERSION_V1", "v1"),
  });
}
