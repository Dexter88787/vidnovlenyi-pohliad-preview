import assert from "node:assert/strict";
import test from "node:test";
import {
  canCreatePayment,
  isValidScheduleDate,
  isValidScheduleTime,
  STATUS_TRANSITIONS,
} from "../runtime/workflow.mjs";

test("keeps lead status transitions explicit", () => {
  assert.deepEqual(STATUS_TRANSITIONS.attended.allowedFrom, ["scheduled"]);
  assert.deepEqual(STATUS_TRANSITIONS.no_procedure.allowedFrom, ["attended"]);
  assert.equal(STATUS_TRANSITIONS.paid, undefined);
});

test("allows a first and repeat payment only after attendance", () => {
  assert.equal(canCreatePayment("attended"), true);
  assert.equal(canCreatePayment("paid"), true);
  assert.equal(canCreatePayment("scheduled"), false);
});

test("validates schedule values before PostgreSQL", () => {
  assert.equal(isValidScheduleDate("2026-08-15"), true);
  assert.equal(isValidScheduleDate("2026-02-30"), false);
  assert.equal(isValidScheduleTime("09:30"), true);
  assert.equal(isValidScheduleTime("24:00"), false);
});
