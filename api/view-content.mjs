import {
  allowSameOrigin,
  clientIp,
  methodAllowed,
  optionalEnv,
  readJson,
  sendJson,
  userAgent,
} from "../runtime/http.mjs";
import { safeText, safeUrl } from "../runtime/security.mjs";
import { sendViewContent } from "../runtime/meta.mjs";
import { hasMetaEntryConsent } from "../runtime/meta-entry.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export default async function handler(request, response) {
  if (!methodAllowed(request, response, "POST")) return;
  if (!allowSameOrigin(request)) return sendJson(response, 403, { ok: false, error: "origin_denied" });
  try {
    const body = await readJson(request);
    const consentVersion = safeText(body.consent_version, 40);
    const trackingConfigured = Boolean(optionalEnv("META_PIXEL_ID_V1"))
      && consentVersion === optionalEnv("CONSENT_VERSION_V1", "v1");
    const signedEntry = hasMetaEntryConsent(request, optionalEnv("META_ENTRY_TOKEN_SECRET_V1"));
    const permitted = body.meta_consent === true || Boolean(signedEntry);
    if (!permitted || !trackingConfigured || !UUID.test(String(body.event_id || ""))) {
      return sendJson(response, 400, { ok: false, error: "invalid_event" });
    }
    const expectedOrigin = process.env.PUBLIC_SITE_ORIGIN_V1 || "";
    const result = await sendViewContent({
      eventId: body.event_id,
      eventTime: Math.floor(Date.now() / 1000),
      eventSourceUrl: safeUrl(body.event_source_url, expectedOrigin),
      fbp: safeText(body.fbp, 220),
      fbc: safeText(body.fbc, 220),
      clientIp: clientIp(request),
      userAgent: userAgent(request),
    });
    return sendJson(response, result.ok ? 200 : 202, { ok: result.ok });
  } catch {
    return sendJson(response, 202, { ok: false });
  }
}
