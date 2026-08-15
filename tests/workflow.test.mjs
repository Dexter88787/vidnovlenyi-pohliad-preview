import assert from "node:assert/strict";
import test from "node:test";
import {
  canCreatePayment,
  requiresConfirmation,
  STATUS_TRANSITIONS,
} from "../runtime/workflow.mjs";

test("keeps lead status transitions explicit", () => {
  assert.deepEqual(STATUS_TRANSITIONS.attended.allowedFrom, ["scheduled"]);
  assert.deepEqual(STATUS_TRANSITIONS.cancelled.allowedFrom, ["scheduled"]);
  assert.deepEqual(STATUS_TRANSITIONS.service_booked.allowedFrom, ["attended"]);
  assert.deepEqual(STATUS_TRANSITIONS.no_service.allowedFrom, ["attended"]);
  assert.equal(STATUS_TRANSITIONS.paid, undefined);
});

test("requires confirmation for negative and terminal CRM outcomes", () => {
  for (const action of ["declined", "no_show", "cancelled", "service_booked", "no_service"]) {
    assert.equal(requiresConfirmation(action), true);
  }
  for (const action of ["contacted", "no_response", "attended", "schedule"]) {
    assert.equal(requiresConfirmation(action), false);
  }
});

test("allows a first and repeat payment only after attendance", () => {
  assert.equal(canCreatePayment("attended"), true);
  assert.equal(canCreatePayment("paid"), true);
  assert.equal(canCreatePayment("scheduled"), false);
});
