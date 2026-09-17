import {
  confirmSchedule,
  getLead,
  getMetaEvent,
  pendingTelegramLeads,
  recordTelegramUpdate,
  releaseTelegramUpdate,
  setTelegramMessage,
  transitionLead,
} from "../runtime/db.mjs";
import { methodAllowed, readJson, requiredEnv, sendJson } from "../runtime/http.mjs";
import { deliverMetaEvent, retryPendingMetaEvents } from "../runtime/meta.mjs";
import { deliverDownstreamMetaEvent } from "../runtime/crm-meta.mjs";
import { safeEqual } from "../runtime/security.mjs";
import { requiresConfirmation, STATUS_TRANSITIONS } from "../runtime/workflow.mjs";
import {
  answerCallback,
  editLeadMessage,
  isAllowedTelegramUser,
  sendLeadMessage,
  telegramRequest,
} from "../runtime/telegram.mjs";

const acknowledgeCallback = (...args) => answerCallback(...args).catch(() => null);

const syncPending = async () => {
  await retryPendingMetaEvents(25);
  const leads = await pendingTelegramLeads(25);
  let delivered = 0;
  for (const lead of leads) {
    try {
      const message = await sendLeadMessage(lead);
      await setTelegramMessage(lead.id, message.chat.id, message.message_id);
      delivered += 1;
    } catch {
      // The row remains pending for the next explicit /sync.
    }
  }
  return delivered;
};

const handleCommand = async (message) => {
  const actorId = message.from?.id;
  if (!isAllowedTelegramUser(actorId)) return;
  const text = String(message.text || "").trim();
  if (/^\/sync(?:@\w+)?$/i.test(text)) {
    const delivered = await syncPending();
    await telegramRequest("sendMessage", {
      chat_id: message.chat.id,
      text: `Синхронізацію завершено. Нових повідомлень: ${delivered}.`,
    });
  }
};

const refreshCurrentLead = async (leadId, view = { mode: "main" }) => {
  const current = await getLead(leadId);
  if (current) await editLeadMessage(current, view);
  return current;
};

const deliverSchedule = async (scheduled) => {
  if (!scheduled?.meta_event_id) return { ok: true, skipped: true };
  try {
    const metaEvent = await getMetaEvent(scheduled.meta_event_id);
    return await deliverDownstreamMetaEvent(metaEvent);
  } catch {
    return { ok: false, errorCode: "delivery_error" };
  }
};

const handleMetaRetry = async (callback, eventId) => {
  await acknowledgeCallback(callback.id, "Повторю надсилання в Meta…");
  const event = await getMetaEvent(eventId);
  const result = event ? await deliverMetaEvent(event) : { ok: false };
  if (event?.lead_id) await refreshCurrentLead(event.lead_id);
  return result;
};

const handleCallback = async (callback) => {
  const actorId = callback.from?.id;
  if (!isAllowedTelegramUser(actorId)) {
    await acknowledgeCallback(callback.id, "Немає доступу", true);
    return;
  }

  const [action, rawId, arg1] = String(callback.data || "").split("|");
  const id = Number(rawId);
  if (!Number.isSafeInteger(id)) {
    await acknowledgeCallback(callback.id, "Некоректна дія", true);
    return;
  }

  if (action === "mr") {
    await handleMetaRetry(callback, id);
    return;
  }

  const lead = await getLead(id);
  if (!lead) {
    await acknowledgeCallback(callback.id, "Заявку не знайдено", true);
    return;
  }

  if (action === "tm") {
    await acknowledgeCallback(callback.id, arg1 === "refresh" ? "Оновлюю…" : "Готово");
    await editLeadMessage(lead, arg1 === "open" ? { mode: "technical" } : { mode: "main" });
    return;
  }

  if (action === "cf") {
    if (!requiresConfirmation(arg1)) {
      await acknowledgeCallback(callback.id, "Дія не підтримується", true);
      return;
    }
    await acknowledgeCallback(callback.id, "Потрібне підтвердження");
    await editLeadMessage(lead, { mode: "confirm", action: arg1 });
    return;
  }

  if (action === "do") {
    if (!requiresConfirmation(arg1) || !STATUS_TRANSITIONS[arg1]) {
      await acknowledgeCallback(callback.id, "Дія не підтримується", true);
      return;
    }
    const changed = await transitionLead({ id: lead.id, actorId, ...STATUS_TRANSITIONS[arg1] });
    if (!changed) {
      await acknowledgeCallback(callback.id, "Статус уже змінився", true);
      await refreshCurrentLead(lead.id);
      return;
    }
    await acknowledgeCallback(callback.id, "Статус оновлено");
    await refreshCurrentLead(lead.id);
    return;
  }

  if (action === "st" && arg1 === "schedule") {
    const scheduled = await confirmSchedule({ id: lead.id, actorId });
    if (!scheduled) {
      await acknowledgeCallback(callback.id, "Статус уже змінився", true);
      await refreshCurrentLead(lead.id);
      return;
    }
    await acknowledgeCallback(callback.id, "Запис підтверджено");
    await deliverSchedule(scheduled);
    await refreshCurrentLead(lead.id);
    return;
  }

  if (action === "st" && requiresConfirmation(arg1)) {
    await acknowledgeCallback(callback.id, "Потрібне підтвердження");
    await editLeadMessage(lead, { mode: "confirm", action: arg1 });
    return;
  }

  if (action === "st" && STATUS_TRANSITIONS[arg1]) {
    const changed = await transitionLead({ id: lead.id, actorId, ...STATUS_TRANSITIONS[arg1] });
    if (!changed) {
      await acknowledgeCallback(callback.id, "Статус уже змінився", true);
      await refreshCurrentLead(lead.id);
      return;
    }
    await acknowledgeCallback(callback.id, "Статус оновлено");
    await refreshCurrentLead(lead.id);
    return;
  }

  await acknowledgeCallback(callback.id, "Дія не підтримується", true);
};

export const processTelegramUpdate = async (update) => {
  if (update?.update_id === undefined) return { ok: false, status: 400 };
  if (!await recordTelegramUpdate(update.update_id)) return { ok: true, duplicate: true };
  try {
    if (update.callback_query) await handleCallback(update.callback_query);
    else if (update.message?.text) await handleCommand(update.message);
    return { ok: true };
  } catch (error) {
    await releaseTelegramUpdate(update.update_id).catch(() => {});
    throw error;
  }
};

export default async function handler(request, response) {
  if (!methodAllowed(request, response, "POST")) return;
  let webhookSecret;
  try { webhookSecret = requiredEnv("TELEGRAM_WEBHOOK_SECRET_V1"); }
  catch { return sendJson(response, 503, { ok: false }); }
  if (!request.headers?.["x-telegram-bot-api-secret-token"]
    || !safeEqual(request.headers["x-telegram-bot-api-secret-token"], webhookSecret)) {
    return sendJson(response, 403, { ok: false });
  }
  try {
    const update = await readJson(request, 64_000);
    const result = await processTelegramUpdate(update);
    return sendJson(response, result.status || 200, result);
  } catch {
    return sendJson(response, 500, { ok: false });
  }
}
