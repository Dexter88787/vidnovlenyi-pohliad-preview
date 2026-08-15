import {
  getLeadBySubmissionId,
  insertLead,
  markTelegramPending,
  recentLeadCountByIp,
  setTelegramMessage,
} from "../runtime/db.mjs";
import {
  allowSameOrigin,
  clientIp,
  methodAllowed,
  optionalEnv,
  readJson,
  sendJson,
  userAgent,
} from "../runtime/http.mjs";
import {
  encryptText,
  hmacSha256,
  leadCode,
  normalizePhone,
  safeText,
  safeUrl,
  sha256,
} from "../runtime/security.mjs";
import { deliverMetaEvent, enqueueLeadMetaEvent } from "../runtime/meta.mjs";
import { sendLeadMessage } from "../runtime/telegram.mjs";
import { hasMetaEntryConsent } from "../runtime/meta-entry.mjs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ATTRIBUTION_FIELDS = [
  "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term",
  "campaign_id", "adset_id", "ad_id", "placement",
];

const attributionFrom = (value) => Object.fromEntries(
  ATTRIBUTION_FIELDS.map((key) => [key, safeText(value?.[key], 180)]).filter(([, item]) => item),
);

const deliverLead = async ({ lead, created, response, ip, request }) => {
  const leadEventId = `lead:${lead.submission_id}`;
  const deliverMeta = async () => {
    if (!lead.meta_consent) return { ok: false, skipped: true };
    try {
      const metaEvent = await enqueueLeadMetaEvent(lead, leadEventId, Math.floor(Date.now() / 1000));
      return await deliverMetaEvent(metaEvent, { clientIp: ip, userAgent: userAgent(request) });
    } catch {
      return { ok: false, errorCode: "delivery_error" };
    }
  };
  const deliverTelegram = async () => {
    if (lead.telegram_message_id) return;
    try {
      const message = await sendLeadMessage(lead);
      await setTelegramMessage(lead.id, message.chat.id, message.message_id);
    } catch {
      await markTelegramPending(lead.id);
    }
  };
  const [metaResult] = await Promise.all([deliverMeta(), deliverTelegram()]);
  return sendJson(response, created ? 201 : 200, {
    ok: true,
    lead_id: leadCode(lead.id),
    meta_status: !lead.meta_consent ? "not_permitted" : metaResult.ok ? "sent" : "pending",
  });
};

export default async function handler(request, response) {
  if (!methodAllowed(request, response, "POST")) return;
  if (!allowSameOrigin(request)) return sendJson(response, 403, { ok: false, error: "origin_denied" });
  try {
    const body = await readJson(request);
    if (!UUID.test(String(body.submission_id || ""))) return sendJson(response, 400, { ok: false, error: "invalid_submission_id" });
    if (body.contact_consent !== true) return sendJson(response, 400, { ok: false, error: "contact_consent_required" });
    if (safeText(body.website, 20)) return sendJson(response, 202, { ok: true });
    const existing = await getLeadBySubmissionId(body.submission_id);
    const ip = clientIp(request);
    if (existing) return deliverLead({ lead: existing, created: false, response, ip, request });
    if (Number(body.elapsed_ms || 0) < 1_500) return sendJson(response, 429, { ok: false, error: "submit_too_fast" });

    const ipHash = hmacSha256(ip || "unknown", process.env.LEAD_HASH_SECRET_V1);
    if (await recentLeadCountByIp(ipHash, 15) >= 5) return sendJson(response, 429, { ok: false, error: "rate_limited" });

    const phone = normalizePhone(body.phone);
    const encrypted = encryptText(phone, process.env.LEAD_DATA_ENCRYPTION_KEY_V1);
    const phoneHash = hmacSha256(phone, process.env.LEAD_HASH_SECRET_V1);
    const externalId = sha256(`lead:${body.submission_id}`);
    const consentVersion = safeText(body.consent_version, 40) || "v1";
    const signedEntry = hasMetaEntryConsent(request, optionalEnv("META_ENTRY_TOKEN_SECRET_V1"));
    const metaConsent = Boolean(optionalEnv("META_PIXEL_ID_V1"))
      && consentVersion === optionalEnv("CONSENT_VERSION_V1", "v1")
      && (body.meta_consent === true || Boolean(signedEntry));
    const expectedOrigin = process.env.PUBLIC_SITE_ORIGIN_V1 || "";
    const result = await insertLead({
      submissionId: body.submission_id,
      phoneCiphertext: encrypted.ciphertext,
      phoneIv: encrypted.iv,
      phoneTag: encrypted.tag,
      phoneHash,
      externalId,
      ipHash,
      metaConsent,
      contactConsent: true,
      consentVersion,
      source: safeText(body.source, 80) || "restored-look",
      angle: safeText(body.angle, 40) || "direct",
      attribution: attributionFrom(body.attribution),
      fbp: safeText(body.attribution?.fbp, 220),
      fbc: safeText(body.attribution?.fbc, 220),
      eventSourceUrl: safeUrl(body.event_source_url, expectedOrigin) || expectedOrigin,
    });
    const lead = result.lead;
    if (!lead) throw new Error("lead_not_saved");

    return deliverLead({ lead, created: result.created, response, ip, request });
  } catch (error) {
    const code = ["invalid_phone", "invalid_encryption_key", "missing_encryption_key", "missing_hash_secret"].includes(error?.message)
      ? error.message
      : "lead_delivery_failed";
    return sendJson(response, code === "invalid_phone" ? 400 : 503, { ok: false, error: code });
  }
}
