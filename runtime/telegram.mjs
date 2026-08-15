import { requiredEnv } from "./http.mjs";
import { decryptText, leadCode } from "./security.mjs";
import { metaStatusForLead } from "./db.mjs";

const esc = (value) => String(value ?? "")
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;");

export const allowedTelegramUsers = () => new Set(
  requiredEnv("TELEGRAM_ALLOWED_USER_IDS_V1").split(",").map((value) => value.trim()).filter(Boolean),
);

export const isAllowedTelegramUser = (id) => allowedTelegramUsers().has(String(id));

export const telegramRequest = async (method, payload) => {
  const token = requiredEnv("TELEGRAM_BOT_TOKEN_V1");
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(3_500),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok
    && /^editMessage/.test(method)
    && /message is not modified/i.test(String(result.description || ""))) {
    return result.result ?? true;
  }
  if (!response.ok || !result.ok) throw new Error(`telegram_${method}_failed`);
  return result.result;
};

const statusLabel = {
  new: "Нова заявка",
  contacted: "Зв’язалися",
  no_response: "Не відповідає",
  declined: "Відмовилась",
  scheduled: "Запис підтверджено",
  attended: "Прийшла",
  no_show: "Не прийшла",
  no_procedure: "Без процедури",
  paid: "Оплатила",
};

const metaLine = (events, name) => {
  const event = events.find((item) => item.event_name === name);
  if (!event) return `${name}: не створено`;
  if (event.delivery_status === "sent") return `${name}: надіслано`;
  return `${name}: очікує повтору`;
};

const attributionLine = (lead) => {
  const attribution = lead.attribution || {};
  return [
    attribution.campaign_id || attribution.utm_campaign || "campaign —",
    attribution.adset_id || attribution.utm_term || "ad set —",
    attribution.ad_id || attribution.utm_content || "ad —",
    attribution.placement || "placement —",
  ].map(esc).join(" → ");
};

export const leadKeyboard = (lead, metaEvents = []) => {
  const id = lead.id;
  const rows = [];
  if (["new", "no_response"].includes(lead.status)) rows.push([
    { text: "Зв’язалася", callback_data: `st|${id}|contacted` },
    { text: "Не відповідає", callback_data: `st|${id}|no_response` },
  ]);
  if (["new", "contacted", "no_response"].includes(lead.status)) rows.push([
    { text: "Дату й час узгоджено", callback_data: `st|${id}|schedule` },
    { text: "Відмовилась", callback_data: `st|${id}|declined` },
  ]);
  if (lead.status === "scheduled") rows.push([
    { text: "Прийшла", callback_data: `st|${id}|attended` },
    { text: "Не прийшла", callback_data: `st|${id}|no_show` },
    { text: "Перенесла", callback_data: `st|${id}|reschedule` },
  ]);
  if (lead.status === "attended") rows.push([
    { text: "Оплатила", callback_data: `st|${id}|paid` },
    { text: "Без процедури", callback_data: `st|${id}|no_procedure` },
  ]);
  if (lead.status === "paid") rows.push([
    { text: "Додати повторну оплату", callback_data: `st|${id}|paid` },
  ]);
  const pending = metaEvents.find((event) => event.delivery_status !== "sent");
  if (pending) rows.push([{ text: `Повторити Meta · ${pending.event_name}`, callback_data: `mr|${pending.id}` }]);
  return { inline_keyboard: rows };
};

export const renderLeadMessage = async (lead) => {
  const phone = decryptText({
    ciphertext: lead.phone_ciphertext,
    iv: lead.phone_iv,
    tag: lead.phone_tag,
  }, requiredEnv("LEAD_DATA_ENCRYPTION_KEY_V1"));
  const events = await metaStatusForLead(lead.id);
  const appointment = lead.appointment_date
    ? `\n\n<b>Запис</b>\n${esc(lead.appointment_date)} · ${esc(String(lead.appointment_time || "").slice(0, 5))} · Europe/Warsaw`
    : "";
  const text = `<b>Нова заявка · ${leadCode(lead.id)}</b>\n\n`+
    `<b>Джерело</b>\n${attributionLine(lead)}\n\n`+
    `<b>Статус</b>\n${esc(statusLabel[lead.status] || lead.status)}${appointment}\n\n`+
    `<b>Телефон</b>\n<code>${esc(phone)}</code>\n\n`+
    `<b>Meta</b>\n${esc(metaLine(events, "Lead"))}\n${esc(metaLine(events, "Schedule"))}\n${esc(metaLine(events, "Purchase"))}`;
  return { text, replyMarkup: leadKeyboard(lead, events) };
};

export const sendLeadMessage = async (lead) => {
  const rendered = await renderLeadMessage(lead);
  return telegramRequest("sendMessage", {
    chat_id: requiredEnv("TELEGRAM_CHAT_ID_V1"),
    text: rendered.text,
    parse_mode: "HTML",
    reply_markup: rendered.replyMarkup,
    disable_web_page_preview: true,
  });
};

export const editLeadMessage = async (lead) => {
  if (!lead.telegram_chat_id || !lead.telegram_message_id) return null;
  const rendered = await renderLeadMessage(lead);
  return telegramRequest("editMessageText", {
    chat_id: lead.telegram_chat_id,
    message_id: Number(lead.telegram_message_id),
    text: rendered.text,
    parse_mode: "HTML",
    reply_markup: rendered.replyMarkup,
    disable_web_page_preview: true,
  });
};

export const editLeadKeyboard = (lead, replyMarkup) => telegramRequest("editMessageReplyMarkup", {
  chat_id: lead.telegram_chat_id,
  message_id: Number(lead.telegram_message_id),
  reply_markup: replyMarkup,
});

export const answerCallback = (callbackQueryId, text, showAlert = false) => telegramRequest("answerCallbackQuery", {
  callback_query_id: callbackQueryId,
  text,
  show_alert: showAlert,
});

export const dateKeyboard = (leadId) => {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Warsaw",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const buttons = [0, 1, 2, 3].map((offset) => {
    const date = new Date(Date.now() + offset * 86_400_000);
    const value = formatter.format(date).replaceAll("-", "");
    return { text: offset === 0 ? "Сьогодні" : formatter.format(date), callback_data: `d|${leadId}|${value}` };
  });
  return {
    inline_keyboard: [buttons.slice(0, 2), buttons.slice(2), [{ text: "Інша: /schedule ID YYYY-MM-DD HH:MM", callback_data: `noop|${leadId}` }]],
  };
};

export const timeKeyboard = (leadId, yyyymmdd) => ({
  inline_keyboard: [
    ["1000", "1200", "1400"].map((time) => ({ text: `${time.slice(0, 2)}:${time.slice(2)}`, callback_data: `t|${leadId}|${yyyymmdd}|${time}` })),
    ["1600", "1800", "2000"].map((time) => ({ text: `${time.slice(0, 2)}:${time.slice(2)}`, callback_data: `t|${leadId}|${yyyymmdd}|${time}` })),
  ],
});

export const scheduleConfirmKeyboard = (leadId, yyyymmdd, hhmm) => ({
  inline_keyboard: [[
    { text: "Підтвердити запис", callback_data: `sc|${leadId}|${yyyymmdd}|${hhmm}` },
    { text: "Змінити", callback_data: `st|${leadId}|schedule` },
  ]],
});

export const paymentConfirmKeyboard = (paymentId) => ({
  inline_keyboard: [[
    { text: "Підтвердити оплату", callback_data: `pc|${paymentId}|yes` },
    { text: "Скасувати", callback_data: `pc|${paymentId}|no` },
  ]],
});
