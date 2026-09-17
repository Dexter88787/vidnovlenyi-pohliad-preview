import assert from "node:assert/strict";
import test from "node:test";
import {
  attributionLines,
  confirmationKeyboard,
  formatWarsawTimestamp,
  leadKeyboard,
  metaSummary,
  resolveOperatorLabel,
  technicalKeyboard,
} from "../runtime/telegram-ui.mjs";

const buttonTexts = (keyboard) => keyboard.inline_keyboard.flat().map((button) => button.text);

test("renders the compact CRM keyboard for every active status", () => {
  assert.deepEqual(buttonTexts(leadKeyboard({ id: 1, status: "new" })), [
    "📞 Зв’язались",
    "📅 Запис підтверджено",
    "⏳ Не відповідає",
    "❌ Відмовилась",
    "⚙️ Технічне",
  ]);
  assert.deepEqual(buttonTexts(leadKeyboard({ id: 1, status: "scheduled" })), [
    "✅ Прийшла",
    "🚫 Не прийшла",
    "❌ Скасувала запис",
    "⚙️ Технічне",
  ]);
  assert.deepEqual(buttonTexts(leadKeyboard({ id: 1, status: "attended" })), [
    "🎯 Записалась на послугу",
    "➖ Не записалась на послугу",
    "⚙️ Технічне",
  ]);
  assert.deepEqual(buttonTexts(leadKeyboard({ id: 1, status: "service_booked" })), ["⚙️ Технічне"]);
  assert.deepEqual(buttonTexts(leadKeyboard({ id: 1, status: "no_procedure" })), ["⚙️ Технічне"]);
  assert.deepEqual(buttonTexts(leadKeyboard({ id: 1, status: "paid" })), ["⚙️ Технічне"]);
});

test("uses confirmation and technical submenus without commands", () => {
  assert.deepEqual(buttonTexts(confirmationKeyboard(7, "cancelled")), ["✅ Підтвердити", "← Назад"]);
  assert.deepEqual(buttonTexts(technicalKeyboard({ id: 7 }, [
    { id: 3, event_name: "Schedule", delivery_status: "failed" },
    { id: 4, event_name: "Lead", delivery_status: "sent" },
  ])), ["🔄 Повторити Meta · Schedule", "🔃 Оновити повідомлення", "← Назад"]);
});

test("hides missing attribution and expands fields that exist", () => {
  assert.deepEqual(attributionLines({ attribution: {} }), ["Джерело не визначено"]);
  assert.deepEqual(attributionLines({ attribution: {
    utm_source: "meta",
    utm_medium: "paid_social",
    utm_campaign: "c01",
    campaign_id: "12001",
    utm_content: "v01",
    ad_id: "12003",
    placement: "instagram_reels",
  } }), [
    "Джерело: meta · paid_social",
    "Кампанія: c01 · ID 12001",
    "Оголошення: v01 · ID 12003",
    "Розміщення: instagram_reels",
  ]);
});

test("shows only Lead and Schedule in the compact Meta status", () => {
  assert.equal(metaSummary([
    { event_name: "Lead", delivery_status: "sent" },
    { event_name: "Schedule", delivery_status: "pending" },
    { event_name: "Purchase", delivery_status: "sent" },
  ]), "Lead ✓ · Schedule ⏳");
});

test("uses explicit operator labels and Warsaw time", () => {
  assert.equal(resolveOperatorLabel({ 11: "Богдан", 22: "Аня" }, 22), "Аня");
  assert.equal(formatWarsawTimestamp("2026-08-15T17:43:00.000Z"), "15.08.2026 · 19:43");
});
