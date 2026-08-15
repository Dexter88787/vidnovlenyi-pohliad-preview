import {
  methodAllowed,
  optionalEnv,
  requiredEnv,
  sendJson,
} from "../runtime/http.mjs";
import { safeEqual } from "../runtime/security.mjs";
import { telegramRequest } from "../runtime/telegram.mjs";
import { processTelegramUpdate } from "./telegram-webhook.mjs";

const environment = () => optionalEnv("VERCEL_ENV");

const normalizeOrigin = (value) => {
  const raw = String(value || "").trim().replace(/\/$/, "");
  if (!raw) return "";
  return raw.startsWith("https://") ? raw : `https://${raw}`;
};

const previewAutomationAccess = (request) => {
  const provided = String(request.headers?.["x-vercel-protection-bypass"] || "");
  const expected = optionalEnv("VERCEL_AUTOMATION_BYPASS_SECRET");
  return Boolean(provided && expected && safeEqual(provided, expected));
};

const collectDiscovery = (updates = []) => {
  const chats = new Map();
  const actors = new Set();

  for (const update of updates) {
    const message = update.message || update.edited_message || update.channel_post;
    const membership = update.my_chat_member || update.chat_member;
    const chat = message?.chat || membership?.chat;
    const actor = message?.from || membership?.from || update.callback_query?.from;

    if (chat && ["group", "supergroup"].includes(chat.type)) {
      chats.set(String(chat.id), { chat_id: String(chat.id), type: chat.type });
    }
    if (actor?.id && !actor.is_bot) actors.add(String(actor.id));
    for (const member of message?.new_chat_members || []) {
      if (member?.id && !member.is_bot) actors.add(String(member.id));
    }
  }

  return { chats: [...chats.values()], actor_ids: [...actors] };
};

export default async function handler(request, response) {
  if (!methodAllowed(request, response, "POST")) return;

  const action = String(request.body?.action || "discover");
  try {
    if (action === "discover") {
      if (environment() !== "preview") return sendJson(response, 404, { ok: false });
      const webhook = await telegramRequest("getWebhookInfo", {});
      if (webhook?.url) {
        return sendJson(response, 409, { ok: false, error: "webhook_already_registered" });
      }
      const updates = await telegramRequest("getUpdates", {
        timeout: 0,
        limit: 100,
        allowed_updates: ["message", "my_chat_member", "chat_member"],
      });
      return sendJson(response, 200, { ok: true, ...collectDiscovery(updates) });
    }

    if (action === "register") {
      const currentEnvironment = environment();
      const isPreview = currentEnvironment === "preview";
      const isProduction = currentEnvironment === "production";
      if (!isPreview && !isProduction) return sendJson(response, 404, { ok: false });

      let origin = "";
      let webhookUrl = "";
      if (isPreview) {
        if (!previewAutomationAccess(request)) return sendJson(response, 403, { ok: false });
        const bypassSecret = requiredEnv("VERCEL_AUTOMATION_BYPASS_SECRET");
        origin = normalizeOrigin(optionalEnv("VERCEL_BRANCH_URL") || optionalEnv("VERCEL_URL"));
        webhookUrl = `${origin}/api/telegram-webhook?x-vercel-protection-bypass=${encodeURIComponent(bypassSecret)}`;
      } else {
        const setupSecret = requiredEnv("TELEGRAM_SETUP_SECRET_V1");
        if (!request.headers?.["x-telegram-setup-secret"]
          || !safeEqual(request.headers["x-telegram-setup-secret"], setupSecret)) {
          return sendJson(response, 403, { ok: false });
        }
        origin = normalizeOrigin(requiredEnv("PUBLIC_SITE_ORIGIN_V1"));
        webhookUrl = `${origin}/api/telegram-webhook`;
      }

      requiredEnv("TELEGRAM_CHAT_ID_V1");
      requiredEnv("TELEGRAM_ALLOWED_USER_IDS_V1");
      const secretToken = requiredEnv("TELEGRAM_WEBHOOK_SECRET_V1");
      if (!origin.startsWith("https://")) {
        return sendJson(response, 400, { ok: false, error: "public_origin_invalid" });
      }
      await telegramRequest("setWebhook", {
        url: webhookUrl,
        secret_token: secretToken,
        allowed_updates: ["message", "callback_query"],
        drop_pending_updates: false,
      });
      return sendJson(response, 200, { ok: true, registered: true });
    }

    if (action === "poll") {
      if (environment() !== "preview") return sendJson(response, 404, { ok: false });
      await telegramRequest("deleteWebhook", { drop_pending_updates: false });
      const updates = await telegramRequest("getUpdates", {
        timeout: 0,
        limit: 100,
        allowed_updates: ["message", "callback_query"],
      });
      let processed = 0;
      let failed = 0;
      let callbacks = 0;
      let messages = 0;
      let lastAcknowledgedUpdateId = null;
      const failureCodes = [];
      const orderedUpdates = [...updates].sort((left, right) => Number(left.update_id) - Number(right.update_id));
      for (const update of orderedUpdates) {
        if (update.callback_query) callbacks += 1;
        else if (update.message) messages += 1;
        try {
          const result = await processTelegramUpdate(update);
          if (result.ok && !result.duplicate) processed += 1;
          if (result.ok) lastAcknowledgedUpdateId = Number(update.update_id);
        } catch (error) {
          failed += 1;
          failureCodes.push(String(error?.message || "telegram_update_failed").slice(0, 80));
          break;
        }
      }
      if (Number.isSafeInteger(lastAcknowledgedUpdateId)) {
        await telegramRequest("getUpdates", {
          offset: lastAcknowledgedUpdateId + 1,
          timeout: 0,
          limit: 1,
          allowed_updates: ["message", "callback_query"],
        });
      }
      return sendJson(response, failed ? 503 : 200, {
        ok: failed === 0,
        processed,
        failed,
        callbacks,
        messages,
        retry_pending: failed > 0,
        failure_codes: failureCodes,
      });
    }

    return sendJson(response, 400, { ok: false, error: "unsupported_action" });
  } catch {
    return sendJson(response, 503, { ok: false, error: "telegram_setup_failed" });
  }
}
