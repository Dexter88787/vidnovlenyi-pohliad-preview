import { deliverMetaEvent } from "./meta.mjs";

const DOWNSTREAM_EVENTS = new Set(["Schedule", "Purchase"]);

export const deliverDownstreamMetaEvent = async (metaEvent) => {
  if (!metaEvent || !DOWNSTREAM_EVENTS.has(metaEvent.event_name)) {
    return { ok: false, errorCode: "unsupported_downstream_event" };
  }
  return deliverMetaEvent(metaEvent);
};
