import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";

const root = resolve(import.meta.dirname, "..");
const webhook = await readFile(resolve(root, "api", "telegram-webhook.mjs"), "utf8");
const database = await readFile(resolve(root, "runtime", "db.mjs"), "utf8");
const migration = await readFile(resolve(root, "migrations", "002_simplified_telegram_crm.sql"), "utf8");

test("keeps calendar and payment commands outside the daily bot flow", () => {
  assert.equal(webhook.includes("/schedule"), false);
  assert.equal(webhook.includes("/pay"), false);
});

test("acknowledges long Telegram actions before external delivery", () => {
  const metaRetry = webhook.slice(webhook.indexOf("const handleMetaRetry"), webhook.indexOf("const handleCallback"));
  assert.ok(metaRetry.indexOf("await acknowledgeCallback") < metaRetry.indexOf("await deliverMetaEvent"));

  const schedule = webhook.slice(
    webhook.indexOf('if (action === "st" && arg1 === "schedule")'),
    webhook.indexOf('if (action === "st" && requiresConfirmation'),
  );
  assert.ok(schedule.indexOf("await acknowledgeCallback") < schedule.indexOf("await deliverSchedule"));
});

test("creates one Schedule event without appointment details", () => {
  assert.match(database, /'schedule:' \|\| id \|\| ':v1'/);
  assert.match(database, /appointment_date = NULL, appointment_time = NULL/);
  assert.match(database, /ON CONFLICT \(event_id\) DO NOTHING/);
});

test("adds new statuses without removing legacy values", () => {
  for (const status of ["cancelled", "service_booked", "no_service", "no_procedure", "paid"]) {
    assert.ok(migration.includes(`'${status}'`));
  }
});
