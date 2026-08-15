import { healthCheck } from "../runtime/db.mjs";
import { optionalEnv, sendJson } from "../runtime/http.mjs";

const configured = (name) => Boolean(optionalEnv(name));

export default async function handler(request, response) {
  if (request.method !== "GET") return sendJson(response, 405, { ok: false, error: "method_not_allowed" });
  let database = false;
  try { database = await healthCheck(); } catch { database = false; }
  const checks = {
    database,
    meta: configured("META_PIXEL_ID_V1") && configured("META_CAPI_ACCESS_TOKEN_V1") && configured("META_GRAPH_API_VERSION_V1"),
    telegram: configured("TELEGRAM_BOT_TOKEN_V1")
      && configured("TELEGRAM_CHAT_ID_V1")
      && configured("TELEGRAM_ALLOWED_USER_IDS_V1")
      && configured("TELEGRAM_WEBHOOK_SECRET_V1"),
    security: configured("PUBLIC_SITE_ORIGIN_V1")
      && configured("LEAD_DATA_ENCRYPTION_KEY_V1")
      && configured("LEAD_HASH_SECRET_V1"),
    privacy: optionalEnv("PRIVACY_NOTICE_READY_V1") === "true" && configured("CONSENT_VERSION_V1"),
  };
  return sendJson(response, Object.values(checks).every(Boolean) ? 200 : 503, { ok: Object.values(checks).every(Boolean), checks });
}
