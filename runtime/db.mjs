import { neon } from "@neondatabase/serverless";
import { requiredEnv } from "./http.mjs";

let client;
const sql = () => {
  if (!client) client = neon(requiredEnv("DATABASE_URL"));
  return client;
};

export const query = (text, params = []) => sql().query(text, params);

export const insertLead = async (lead) => {
  const inserted = await query(`
    INSERT INTO leads (
      submission_id, phone_ciphertext, phone_iv, phone_tag, phone_hash, external_id,
      ip_hash, meta_consent, contact_consent, consent_version, source, angle, attribution,
      fbp, fbc, event_source_url
    ) VALUES (
      $1::uuid, $2, $3, $4, $5, $6,
      $7, $8, $9, $10, $11, $12, $13::jsonb,
      $14, $15, $16
    )
    ON CONFLICT (submission_id) DO NOTHING
    RETURNING *
  `, [
    lead.submissionId,
    lead.phoneCiphertext,
    lead.phoneIv,
    lead.phoneTag,
    lead.phoneHash,
    lead.externalId,
    lead.ipHash,
    lead.metaConsent,
    lead.contactConsent,
    lead.consentVersion,
    lead.source,
    lead.angle,
    JSON.stringify(lead.attribution),
    lead.fbp || null,
    lead.fbc || null,
    lead.eventSourceUrl || null,
  ]);
  if (inserted[0]) return { lead: inserted[0], created: true };
  const existing = await query("SELECT * FROM leads WHERE submission_id = $1::uuid LIMIT 1", [lead.submissionId]);
  return { lead: existing[0], created: false };
};

export const getLead = async (id) => (await query("SELECT * FROM leads WHERE id = $1 LIMIT 1", [id]))[0] || null;

export const getLeadBySubmissionId = async (submissionId) => (await query(
  "SELECT * FROM leads WHERE submission_id = $1::uuid LIMIT 1",
  [submissionId],
))[0] || null;

export const recentLeadCountByIp = async (ipHash, minutes = 15) => {
  const rows = await query(`
    SELECT count(*)::int AS count FROM leads
    WHERE ip_hash = $1 AND created_at > now() - ($2::text || ' minutes')::interval
  `, [ipHash, minutes]);
  return Number(rows[0]?.count || 0);
};

export const setTelegramMessage = async (id, chatId, messageId) => (await query(`
  UPDATE leads
  SET telegram_chat_id = $2, telegram_message_id = $3, telegram_delivery_status = 'sent', updated_at = now()
  WHERE id = $1
  RETURNING *
`, [id, String(chatId), String(messageId)]))[0] || null;

export const markTelegramPending = async (id) => query(`
  UPDATE leads SET telegram_delivery_status = 'pending', updated_at = now() WHERE id = $1
`, [id]);

export const pendingTelegramLeads = (limit = 25) => query(`
  SELECT * FROM leads
  WHERE telegram_message_id IS NULL AND telegram_delivery_status IN ('pending', 'failed')
  ORDER BY created_at ASC
  LIMIT $1
`, [limit]);

export const transitionLead = async ({ id, actorId, toStatus, allowedFrom, note = "" }) => {
  const rows = await query(`
    WITH previous AS (
      SELECT id, status FROM leads WHERE id = $1 AND status = ANY($4::text[]) FOR UPDATE
    ), changed AS (
      UPDATE leads
      SET status = $3, version = version + 1, updated_at = now()
      FROM previous
      WHERE leads.id = previous.id
      RETURNING leads.*, previous.status AS previous_status
    ), logged AS (
      INSERT INTO lead_transitions (lead_id, from_status, to_status, actor_telegram_id, note)
      SELECT $1, previous_status, $3, $2, $5 FROM changed
    )
    SELECT * FROM changed
  `, [id, String(actorId), toStatus, allowedFrom, note]);
  return rows[0] || null;
};

export const confirmSchedule = async ({ id, actorId }) => {
  const rows = await query(`
    WITH previous AS (
      SELECT id, status, meta_consent, event_source_url
      FROM leads
      WHERE id = $1 AND status = ANY($3::text[])
      FOR UPDATE
    ), changed AS (
      UPDATE leads
      SET status = 'scheduled', appointment_date = NULL, appointment_time = NULL,
          appointment_timezone = NULL, version = version + 1, updated_at = now()
      FROM previous
      WHERE leads.id = previous.id
      RETURNING leads.*, previous.status AS previous_status,
                previous.meta_consent AS previous_meta_consent
    ), logged AS (
      INSERT INTO lead_transitions (lead_id, from_status, to_status, actor_telegram_id, note)
      SELECT id, previous_status, 'scheduled', $2, 'booking_confirmed_without_datetime' FROM changed
    ), meta AS (
      INSERT INTO meta_events (
        lead_id, event_id, event_name, event_time, action_source, event_source_url, custom_data
      )
      SELECT id, 'schedule:' || id || ':v1', 'Schedule', extract(epoch FROM now())::bigint,
             'other', event_source_url, '{}'::jsonb
      FROM changed
      WHERE previous_meta_consent = true
      ON CONFLICT (event_id) DO NOTHING
      RETURNING id
    )
    SELECT changed.*, (SELECT id FROM meta LIMIT 1) AS meta_event_id
    FROM changed
  `, [
    id,
    String(actorId),
    ["new", "contacted", "no_response", "no_show", "cancelled"],
  ]);
  return rows[0] || null;
};

export const createPaymentDraft = async ({ leadId, amountMinor, currency, actorId, recipientType = "salon" }) => (await query(`
  INSERT INTO payments (lead_id, amount_minor, currency, recipient_type, created_by_telegram_id)
  VALUES ($1, $2, $3, $4, $5)
  RETURNING *
`, [leadId, amountMinor, currency, recipientType, String(actorId)]))[0];

export const cancelPayment = async ({ paymentId, actorId }) => (await query(`
  UPDATE payments
  SET status = 'cancelled', confirmed_by_telegram_id = $2
  WHERE id = $1 AND status = 'pending'
  RETURNING *
`, [paymentId, String(actorId)]))[0] || null;

export const confirmPayment = async ({ paymentId, actorId }) => (await query(`
  WITH previous AS (
    SELECT payments.*, leads.status AS previous_status,
           leads.meta_consent, leads.event_source_url
    FROM payments
    JOIN leads ON leads.id = payments.lead_id
    WHERE payments.id = $1 AND payments.status = 'pending'
      AND leads.status = ANY($3::text[])
    FOR UPDATE OF payments, leads
  ), changed_payment AS (
    UPDATE payments
    SET status = 'confirmed', confirmed_at = now(), confirmed_by_telegram_id = $2
    FROM previous
    WHERE payments.id = previous.id
    RETURNING payments.*
  ), changed_lead AS (
    UPDATE leads
    SET status = 'paid', version = version + 1, updated_at = now()
    FROM previous
    WHERE leads.id = previous.lead_id
    RETURNING leads.id, leads.status, previous.previous_status
  ), logged AS (
    INSERT INTO lead_transitions (lead_id, from_status, to_status, actor_telegram_id, note)
    SELECT id, previous_status, 'paid', $2, 'payment_confirmed'
    FROM changed_lead
    WHERE previous_status <> 'paid'
  ), meta AS (
    INSERT INTO meta_events (
      lead_id, event_id, event_name, event_time, action_source, event_source_url, custom_data
    )
    SELECT lead_id, 'purchase:' || id, 'Purchase', extract(epoch FROM now())::bigint,
           'physical_store', event_source_url,
           jsonb_build_object(
             'value', amount_minor::numeric / 100,
             'currency', currency,
             'order_id', 'PAY-' || id
           )
    FROM previous
    WHERE meta_consent = true
    ON CONFLICT (event_id) DO NOTHING
    RETURNING id
  )
  SELECT changed_payment.*, changed_lead.status AS lead_status,
         (SELECT id FROM meta LIMIT 1) AS meta_event_id
  FROM changed_payment
  JOIN changed_lead ON changed_lead.id = changed_payment.lead_id
`, [paymentId, String(actorId), ["attended", "paid"]]))[0] || null;

export const createMetaEvent = async (event) => (await query(`
  INSERT INTO meta_events (
    lead_id, event_id, event_name, event_time, action_source, event_source_url, custom_data
  ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
  ON CONFLICT (event_id) DO UPDATE SET event_id = EXCLUDED.event_id
  RETURNING *
`, [
  event.leadId || null,
  event.eventId,
  event.eventName,
  event.eventTime,
  event.actionSource,
  event.eventSourceUrl || null,
  JSON.stringify(event.customData || {}),
]))[0];

export const getMetaEvent = async (id) => (await query("SELECT * FROM meta_events WHERE id = $1 LIMIT 1", [id]))[0] || null;

export const updateMetaDelivery = async (id, result) => query(`
  UPDATE meta_events
  SET delivery_status = $2, attempts = attempts + 1, last_attempt_at = now(),
      last_error_code = $3, meta_trace_id = $4, updated_at = now()
  WHERE id = $1
`, [id, result.ok ? "sent" : "failed", result.errorCode || null, result.traceId || null]);

export const pendingMetaEvents = (limit = 25) => query(`
  SELECT * FROM meta_events
  WHERE lead_id IS NOT NULL AND delivery_status IN ('pending', 'failed') AND attempts < 8
  ORDER BY created_at ASC
  LIMIT $1
`, [limit]);

export const metaStatusForLead = async (leadId) => query(`
  SELECT id, event_name, delivery_status, attempts, last_error_code
  FROM meta_events WHERE lead_id = $1 ORDER BY created_at ASC
`, [leadId]);

export const latestTransitionForLead = async (leadId) => (await query(`
  SELECT actor_telegram_id, to_status, created_at
  FROM lead_transitions
  WHERE lead_id = $1
  ORDER BY created_at DESC, id DESC
  LIMIT 1
`, [leadId]))[0] || null;

export const recordTelegramUpdate = async (updateId) => {
  const rows = await query(`
    INSERT INTO telegram_updates (update_id) VALUES ($1)
    ON CONFLICT (update_id) DO NOTHING
    RETURNING update_id
  `, [String(updateId)]);
  return Boolean(rows[0]);
};

export const releaseTelegramUpdate = (updateId) => query(`
  DELETE FROM telegram_updates WHERE update_id = $1
`, [String(updateId)]);

export const healthCheck = async () => {
  const rows = await query(`
    SELECT
      to_regclass('public.schema_migrations') IS NOT NULL
      AND to_regclass('public.leads') IS NOT NULL
      AND to_regclass('public.lead_transitions') IS NOT NULL
      AND to_regclass('public.meta_events') IS NOT NULL
      AND to_regclass('public.telegram_updates') IS NOT NULL
      AND to_regclass('public.payments') IS NOT NULL AS ok
  `);
  return rows[0]?.ok === true;
};
