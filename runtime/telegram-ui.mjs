export const STATUS_LABELS = Object.freeze({
  new: "Нова заявка",
  contacted: "Зв’язались",
  no_response: "Не відповідає",
  declined: "Відмовилась",
  scheduled: "Запис підтверджено",
  attended: "Прийшла",
  no_show: "Не прийшла",
  cancelled: "Скасувала запис",
  service_booked: "Записалась на послугу",
  no_service: "Не записалась на послугу",
  no_procedure: "Не записалась на послугу",
  paid: "Оплатила",
});

export const ACTION_LABELS = Object.freeze({
  declined: "Відмовилась",
  no_show: "Не прийшла",
  cancelled: "Скасувала запис",
  service_booked: "Записалась на послугу",
  no_service: "Не записалась на послугу",
});

export const resolveOperatorLabel = (labels, telegramId) => {
  const label = labels?.[String(telegramId)] || "";
  return String(label).trim() || "Оператор";
};

export const formatWarsawTimestamp = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return "—";
  const parts = Object.fromEntries(new Intl.DateTimeFormat("uk-UA", {
    timeZone: "Europe/Warsaw",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.day}.${parts.month}.${parts.year} · ${parts.hour}:${parts.minute}`;
};

const joinedRef = (code, id) => {
  const safeCode = String(code || "").trim();
  const safeId = String(id || "").trim();
  if (safeCode && safeId && safeCode !== safeId) return `${safeCode} · ID ${safeId}`;
  return safeCode || safeId;
};

export const attributionLines = (lead) => {
  const attribution = lead.attribution || {};
  const lines = [];
  const source = [attribution.utm_source, attribution.utm_medium].filter(Boolean).join(" · ");
  const campaign = joinedRef(attribution.utm_campaign, attribution.campaign_id);
  const adset = joinedRef(attribution.utm_term, attribution.adset_id);
  const ad = joinedRef(attribution.utm_content, attribution.ad_id);
  if (source) lines.push(`Джерело: ${source}`);
  if (campaign) lines.push(`Кампанія: ${campaign}`);
  if (adset) lines.push(`Ad set: ${adset}`);
  if (ad) lines.push(`Оголошення: ${ad}`);
  if (attribution.placement) lines.push(`Розміщення: ${attribution.placement}`);
  return lines.length ? lines : ["Джерело не визначено"];
};

const metaState = (events, name) => {
  const event = events.find((item) => item.event_name === name);
  if (!event) return "—";
  if (event.delivery_status === "sent") return "✓";
  return "⏳";
};

export const metaSummary = (events) => `Lead ${metaState(events, "Lead")} · Schedule ${metaState(events, "Schedule")}`;

export const leadKeyboard = (lead) => {
  const id = lead.id;
  const rows = [];
  if (lead.status === "new") {
    rows.push([
      { text: "📞 Зв’язались", callback_data: `st|${id}|contacted` },
      { text: "📅 Запис підтверджено", callback_data: `st|${id}|schedule` },
    ]);
    rows.push([
      { text: "⏳ Не відповідає", callback_data: `st|${id}|no_response` },
      { text: "❌ Відмовилась", callback_data: `cf|${id}|declined` },
    ]);
  } else if (lead.status === "contacted") {
    rows.push([{ text: "📅 Запис підтверджено", callback_data: `st|${id}|schedule` }]);
    rows.push([
      { text: "⏳ Не відповідає", callback_data: `st|${id}|no_response` },
      { text: "❌ Відмовилась", callback_data: `cf|${id}|declined` },
    ]);
  } else if (lead.status === "no_response") {
    rows.push([
      { text: "📞 Зв’язались", callback_data: `st|${id}|contacted` },
      { text: "📅 Запис підтверджено", callback_data: `st|${id}|schedule` },
    ]);
    rows.push([{ text: "❌ Відмовилась", callback_data: `cf|${id}|declined` }]);
  } else if (lead.status === "scheduled") {
    rows.push([
      { text: "✅ Прийшла", callback_data: `st|${id}|attended` },
      { text: "🚫 Не прийшла", callback_data: `cf|${id}|no_show` },
    ]);
    rows.push([{ text: "❌ Скасувала запис", callback_data: `cf|${id}|cancelled` }]);
  } else if (["no_show", "cancelled"].includes(lead.status)) {
    rows.push([{ text: "📅 Запис підтверджено", callback_data: `st|${id}|schedule` }]);
  } else if (lead.status === "attended") {
    rows.push([{ text: "🎯 Записалась на послугу", callback_data: `cf|${id}|service_booked` }]);
    rows.push([{ text: "➖ Не записалась на послугу", callback_data: `cf|${id}|no_service` }]);
  }
  rows.push([{ text: "⚙️ Технічне", callback_data: `tm|${id}|open` }]);
  return { inline_keyboard: rows };
};

export const confirmationKeyboard = (leadId, action) => ({
  inline_keyboard: [
    [{ text: "✅ Підтвердити", callback_data: `do|${leadId}|${action}` }],
    [{ text: "← Назад", callback_data: `tm|${leadId}|back` }],
  ],
});

export const technicalKeyboard = (lead, metaEvents = []) => {
  const rows = metaEvents
    .filter((event) => event.delivery_status !== "sent")
    .map((event) => [{ text: `🔄 Повторити Meta · ${event.event_name}`, callback_data: `mr|${event.id}` }]);
  rows.push([{ text: "🔃 Оновити повідомлення", callback_data: `tm|${lead.id}|refresh` }]);
  rows.push([{ text: "← Назад", callback_data: `tm|${lead.id}|back` }]);
  return { inline_keyboard: rows };
};
