import { optionalEnv, requiredEnv } from "./http.mjs";
import { decryptText, sha256 } from "./security.mjs";
import {
  createMetaEvent,
  getLead,
  getMetaEvent,
  pendingMetaEvents,
  updateMetaDelivery,
} from "./db.mjs";

const cleanObject = (object) => Object.fromEntries(
  Object.entries(object).filter(([, value]) => value !== undefined && value !== null && value !== ""),
);

export const sendMetaPayload = async (event) => {
  try {
    const pixelId = requiredEnv("META_PIXEL_ID_V1");
    const token = requiredEnv("META_CAPI_ACCESS_TOKEN_V1");
    const version = requiredEnv("META_GRAPH_API_VERSION_V1");
    if (!/^v\d+\.\d+$/.test(version)) return { ok: false, errorCode: "configuration_error", traceId: "" };
    const body = { data: [event] };
    const testCode = optionalEnv("META_TEST_EVENT_CODE_V1");
    if (testCode) body.test_event_code = testCode;
    const response = await fetch(`https://graph.facebook.com/${version}/${pixelId}/events`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3_500),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      return {
        ok: false,
        errorCode: String(result?.error?.code || response.status),
        traceId: result?.error?.fbtrace_id || "",
      };
    }
    return { ok: true, traceId: result?.fbtrace_id || "" };
  } catch (error) {
    const configuration = String(error?.message || "").startsWith("missing_env:");
    return { ok: false, errorCode: configuration ? "configuration_error" : "network_error", traceId: "" };
  }
};

export const sendViewContent = async (input) => {
  const recorded = await createMetaEvent({
    leadId: null,
    eventId: input.eventId,
    eventName: "ViewContent",
    eventTime: input.eventTime,
    actionSource: "website",
    eventSourceUrl: input.eventSourceUrl,
    customData: {
      content_name: "restored-look-landing",
      content_category: "consultation",
    },
  });
  if (recorded.delivery_status === "sent") return { ok: true, alreadySent: true };
  const result = await sendMetaPayload({
    event_name: "ViewContent",
    event_time: input.eventTime,
    event_id: input.eventId,
    action_source: "website",
    event_source_url: input.eventSourceUrl,
    user_data: cleanObject({
      client_ip_address: input.clientIp,
      client_user_agent: input.userAgent,
      fbp: input.fbp,
      fbc: input.fbc,
    }),
    custom_data: recorded.custom_data,
  });
  await updateMetaDelivery(recorded.id, result);
  return result;
};

export const enqueueLeadMetaEvent = (lead, eventId, eventTime) => createMetaEvent({
  leadId: lead.id,
  eventId,
  eventName: "Lead",
  eventTime,
  actionSource: "website",
  eventSourceUrl: lead.event_source_url,
  customData: { content_name: "restored-look-consultation" },
});

const eventPayload = (metaEvent, lead, transient = {}) => {
  const phone = decryptText({
    ciphertext: lead.phone_ciphertext,
    iv: lead.phone_iv,
    tag: lead.phone_tag,
  }, requiredEnv("LEAD_DATA_ENCRYPTION_KEY_V1"));
  return {
    event_name: metaEvent.event_name,
    event_time: Number(metaEvent.event_time),
    event_id: metaEvent.event_id,
    action_source: metaEvent.action_source,
    ...(metaEvent.event_source_url ? { event_source_url: metaEvent.event_source_url } : {}),
    user_data: cleanObject({
      ph: [sha256(phone)],
      external_id: [lead.external_id],
      fbp: lead.fbp,
      fbc: lead.fbc,
      client_ip_address: transient.clientIp,
      client_user_agent: transient.userAgent,
    }),
    custom_data: metaEvent.custom_data || {},
  };
};

export const deliverMetaEvent = async (metaEventOrId, transient = {}) => {
  const metaEvent = typeof metaEventOrId === "object" ? metaEventOrId : await getMetaEvent(metaEventOrId);
  if (!metaEvent) return { ok: false, errorCode: "event_not_found" };
  if (metaEvent.delivery_status === "sent") return { ok: true, alreadySent: true };
  const lead = await getLead(metaEvent.lead_id);
  if (!lead || !lead.meta_consent) {
    const result = { ok: false, errorCode: "consent_missing" };
    await updateMetaDelivery(metaEvent.id, result);
    return result;
  }
  let result;
  try {
    result = await sendMetaPayload(eventPayload(metaEvent, lead, transient));
  } catch {
    result = { ok: false, errorCode: "delivery_error", traceId: "" };
  }
  await updateMetaDelivery(metaEvent.id, result).catch(() => {});
  return result;
};

export const retryPendingMetaEvents = async (limit = 25) => {
  const events = await pendingMetaEvents(limit);
  const results = [];
  for (const event of events) {
    try { results.push(await deliverMetaEvent(event)); }
    catch { results.push({ ok: false, errorCode: "delivery_error" }); }
  }
  return results;
};
