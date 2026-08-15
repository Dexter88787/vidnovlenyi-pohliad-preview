import {
  cancelPayment,
  confirmPayment,
  confirmSchedule,
  createPaymentDraft,
  getLead,
  getMetaEvent,
  pendingTelegramLeads,
  recordTelegramUpdate,
  releaseTelegramUpdate,
  setTelegramMessage,
  transitionLead,
} from "../runtime/db.mjs";
import { methodAllowed, readJson, requiredEnv, sendJson } from "../runtime/http.mjs";
import {
  deliverMetaEvent,
  retryPendingMetaEvents,
} from "../runtime/meta.mjs";
import { deliverDownstreamMetaEvent } from "../runtime/crm-meta.mjs";
import { leadCode, leadIdFromCode, safeEqual } from "../runtime/security.mjs";
import {
  canCreatePayment,
  isValidScheduleDate,
  isValidScheduleTime,
  STATUS_TRANSITIONS,
} from "../runtime/workflow.mjs";
import {
  answerCallback,
  dateKeyboard,
  editLeadKeyboard,
  editLeadMessage,
  isAllowedTelegramUser,
  paymentConfirmKeyboard,
  scheduleConfirmKeyboard,
  sendLeadMessage,
  telegramRequest,
  timeKeyboard,
} from "../runtime/telegram.mjs";

const parseDate = (value) => /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}` : "";
const parseTime = (value) => /^\d{4}$/.test(value) ? `${value.slice(0, 2)}:${value.slice(2)}` : "";
const compactDate = (value) => String(value).replaceAll("-", "");
const compactTime = (value) => String(value).replaceAll(":", "");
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
    await telegramRequest("sendMessage", { chat_id: message.chat.id, text: `Синхронізацію завершено. Нових повідомлень: ${delivered}.` });
    return;
  }
  const schedule = /^\/schedule(?:@\w+)?\s+(LD-\d+)\s+(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2})$/i.exec(text);
  if (schedule) {
    const lead = await getLead(leadIdFromCode(schedule[1]));
    if (!lead?.telegram_message_id) return;
    await editLeadKeyboard(lead, scheduleConfirmKeyboard(lead.id, compactDate(schedule[2]), compactTime(schedule[3])));
    return;
  }
  const payment = /^\/pay(?:@\w+)?\s+(LD-\d+)\s+(\d+(?:[.,]\d{1,2})?)$/i.exec(text);
  if (payment) {
    const lead = await getLead(leadIdFromCode(payment[1]));
    if (!lead?.telegram_message_id || !canCreatePayment(lead.status)) return;
    const amountMinor = Math.round(Number(payment[2].replace(",", ".")) * 100);
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0 || amountMinor > 10_000_000) return;
    const draft = await createPaymentDraft({ leadId: lead.id, amountMinor, currency: "PLN", actorId });
    await editLeadKeyboard(lead, paymentConfirmKeyboard(draft.id));
  }
};

const handleCallback = async (callback) => {
  const actorId = callback.from?.id;
  if (!isAllowedTelegramUser(actorId)) {
    await acknowledgeCallback(callback.id, "Немає доступу", true);
    return;
  }
  const [action, rawId, arg1, arg2] = String(callback.data || "").split("|");
  const id = Number(rawId);
  if (!Number.isSafeInteger(id)) return acknowledgeCallback(callback.id, "Некоректна дія", true);

  if (action === "noop") return acknowledgeCallback(callback.id, "Введіть команду, показану на кнопці.");
  if (action === "mr") {
    const event = await getMetaEvent(id);
    const result = event ? await deliverMetaEvent(event) : { ok: false };
    if (event?.lead_id) {
      const lead = await getLead(event.lead_id);
      if (lead) await editLeadMessage(lead);
    }
    return acknowledgeCallback(callback.id, result.ok ? "Meta надіслано" : "Meta поки недоступна", !result.ok);
  }
  if (action === "pc") {
    if (arg1 !== "yes") {
      await cancelPayment({ paymentId: id, actorId });
      return acknowledgeCallback(callback.id, "Оплату не підтверджено");
    }
    const payment = await confirmPayment({ paymentId: id, actorId });
    if (!payment) return acknowledgeCallback(callback.id, "Оплату вже оброблено", true);
    const lead = await getLead(payment.lead_id);
    let result = { ok: true, skipped: true };
    if (payment.meta_event_id) {
      try {
        const metaEvent = await getMetaEvent(payment.meta_event_id);
        result = await deliverDownstreamMetaEvent(metaEvent);
      } catch {
        result = { ok: false, errorCode: "delivery_error" };
      }
    }
    await editLeadMessage(await getLead(lead.id));
    return acknowledgeCallback(callback.id, result.ok ? "Оплату й Purchase підтверджено" : "Оплату збережено, Meta очікує повтору");
  }

  const lead = await getLead(id);
  if (!lead) return acknowledgeCallback(callback.id, "Заявку не знайдено", true);

  if (action === "st" && ["schedule", "reschedule"].includes(arg1)) {
    await editLeadKeyboard(lead, dateKeyboard(lead.id));
    return acknowledgeCallback(callback.id, "Оберіть дату");
  }
  if (action === "st" && arg1 === "paid") {
    await acknowledgeCallback(callback.id, `Введіть: /pay ${leadCode(lead.id)} 500`, true);
    return;
  }
  if (action === "st" && STATUS_TRANSITIONS[arg1]) {
    const changed = await transitionLead({ id: lead.id, actorId, ...STATUS_TRANSITIONS[arg1] });
    if (!changed) return acknowledgeCallback(callback.id, "Статус уже змінився", true);
    await editLeadMessage(changed);
    return acknowledgeCallback(callback.id, "Статус оновлено");
  }
  if (action === "d") {
    await editLeadKeyboard(lead, timeKeyboard(lead.id, arg1));
    return acknowledgeCallback(callback.id, "Оберіть час");
  }
  if (action === "t") {
    await editLeadKeyboard(lead, scheduleConfirmKeyboard(lead.id, arg1, arg2));
    return acknowledgeCallback(callback.id, `Перевірте: ${parseDate(arg1)} · ${parseTime(arg2)} · Europe/Warsaw`);
  }
  if (action === "sc") {
    const date = parseDate(arg1);
    const time = parseTime(arg2);
    if (!isValidScheduleDate(date) || !isValidScheduleTime(time)) {
      return acknowledgeCallback(callback.id, "Некоректні дата або час", true);
    }
    const scheduled = await confirmSchedule({ id: lead.id, actorId, date, time, timezone: "Europe/Warsaw" });
    if (!scheduled) return acknowledgeCallback(callback.id, "Запис уже змінився", true);
    let metaResult = { ok: true, skipped: true };
    if (scheduled.meta_event_id) {
      try {
        const metaEvent = await getMetaEvent(scheduled.meta_event_id);
        metaResult = await deliverDownstreamMetaEvent(metaEvent);
      } catch {
        metaResult = { ok: false, errorCode: "delivery_error" };
      }
    }
    await editLeadMessage(await getLead(lead.id));
    return acknowledgeCallback(callback.id, metaResult.ok ? "Запис підтверджено" : "Запис збережено, Meta очікує повтору");
  }
  return acknowledgeCallback(callback.id, "Дія не підтримується", true);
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
  let update;
  try {
    update = await readJson(request, 64_000);
    const result = await processTelegramUpdate(update);
    return sendJson(response, result.status || 200, result);
  } catch {
    return sendJson(response, 500, { ok: false });
  }
}
