import { requiredEnv } from "./http.mjs";
import { decryptText, leadCode } from "./security.mjs";
import { latestTransitionForLead, metaStatusForLead } from "./db.mjs";
import {
  ACTION_LABELS,
  attributionLines,
  confirmationKeyboard,
  formatWarsawTimestamp,
  leadKeyboard,
  metaSummary,
  resolveOperatorLabel,
  STATUS_LABELS,
  technicalKeyboard,
} from "./telegram-ui.mjs";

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

const operatorLabels = () => {
  let parsed;
  try {
    parsed = JSON.parse(requiredEnv("TELEGRAM_OPERATOR_LABELS_V1"));
  } catch {
    throw new Error("invalid_env:TELEGRAM_OPERATOR_LABELS_V1");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("invalid_env:TELEGRAM_OPERATOR_LABELS_V1");
  }
  return parsed;
};

const operatorLabel = (telegramId) => resolveOperatorLabel(operatorLabels(), telegramId);

export const renderLeadMessage = async (lead, view = { mode: "main" }) => {
  const phone = decryptText({
    ciphertext: lead.phone_ciphertext,
    iv: lead.phone_iv,
    tag: lead.phone_tag,
  }, requiredEnv("LEAD_DATA_ENCRYPTION_KEY_V1"));
  const [events, transition] = await Promise.all([
    metaStatusForLead(lead.id),
    latestTransitionForLead(lead.id),
  ]);
  const source = attributionLines(lead).map(esc).join("\n");
  const updated = transition
    ? `\n\n<b>Оновив</b>\n${esc(operatorLabel(transition.actor_telegram_id))} · ${esc(formatWarsawTimestamp(transition.created_at))}`
    : "";
  let context = "";
  let replyMarkup = leadKeyboard(lead);
  if (view.mode === "confirm") {
    const action = ACTION_LABELS[view.action];
    context = `\n\n<b>Підтвердити:</b> «${esc(action || view.action)}»?`;
    replyMarkup = confirmationKeyboard(lead.id, view.action);
  } else if (view.mode === "technical") {
    context = "\n\n<b>Технічне меню</b>\nПовторіть невідправлену Meta-подію або оновіть цю картку.";
    replyMarkup = technicalKeyboard(lead, events);
  }
  const text = `<b>Заявка · ${leadCode(lead.id)}</b>\n`+
    `Створено: ${esc(formatWarsawTimestamp(lead.created_at))}\n\n`+
    `<b>Джерело</b>\n${source}\n\n`+
    `<b>Статус</b>\n${esc(STATUS_LABELS[lead.status] || lead.status)}`+
    `${updated}\n\n`+
    `<b>Телефон</b>\n<code>${esc(phone)}</code>\n\n`+
    `<b>Meta</b>\n${esc(metaSummary(events))}${context}`;
  return { text, replyMarkup };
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

export const editLeadMessage = async (lead, view = { mode: "main" }) => {
  if (!lead.telegram_chat_id || !lead.telegram_message_id) return null;
  const rendered = await renderLeadMessage(lead, view);
  return telegramRequest("editMessageText", {
    chat_id: lead.telegram_chat_id,
    message_id: Number(lead.telegram_message_id),
    text: rendered.text,
    parse_mode: "HTML",
    reply_markup: rendered.replyMarkup,
    disable_web_page_preview: true,
  });
};

export const answerCallback = (callbackQueryId, text, showAlert = false) => telegramRequest("answerCallbackQuery", {
  callback_query_id: callbackQueryId,
  text,
  show_alert: showAlert,
});
