export const STATUS_TRANSITIONS = Object.freeze({
  contacted: { toStatus: "contacted", allowedFrom: ["new", "no_response"] },
  no_response: { toStatus: "no_response", allowedFrom: ["new", "contacted"] },
  declined: { toStatus: "declined", allowedFrom: ["new", "contacted", "no_response"] },
  attended: { toStatus: "attended", allowedFrom: ["scheduled"] },
  no_show: { toStatus: "no_show", allowedFrom: ["scheduled"] },
  cancelled: { toStatus: "cancelled", allowedFrom: ["scheduled"] },
  service_booked: { toStatus: "service_booked", allowedFrom: ["attended"] },
  no_service: { toStatus: "no_service", allowedFrom: ["attended"] },
  // Compatibility only: old messages may still contain this callback.
  no_procedure: { toStatus: "no_procedure", allowedFrom: ["attended"] },
});

export const CONFIRMATION_ACTIONS = new Set([
  "declined",
  "no_show",
  "cancelled",
  "service_booked",
  "no_service",
]);

export const requiresConfirmation = (action) => CONFIRMATION_ACTIONS.has(action);

export const canCreatePayment = (status) => ["attended", "paid"].includes(status);
