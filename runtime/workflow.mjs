export const STATUS_TRANSITIONS = Object.freeze({
  contacted: { toStatus: "contacted", allowedFrom: ["new", "no_response"] },
  no_response: { toStatus: "no_response", allowedFrom: ["new", "contacted"] },
  declined: { toStatus: "declined", allowedFrom: ["new", "contacted", "no_response"] },
  attended: { toStatus: "attended", allowedFrom: ["scheduled"] },
  no_show: { toStatus: "no_show", allowedFrom: ["scheduled"] },
  no_procedure: { toStatus: "no_procedure", allowedFrom: ["attended"] },
});

export const canCreatePayment = (status) => ["attended", "paid"].includes(status);

export const isValidScheduleDate = (date) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) return false;
  const parsed = new Date(`${date}T12:00:00Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date;
};

export const isValidScheduleTime = (time) => {
  const match = /^(\d{2}):(\d{2})$/.exec(String(time || ""));
  return Boolean(match && Number(match[1]) < 24 && Number(match[2]) < 60);
};
