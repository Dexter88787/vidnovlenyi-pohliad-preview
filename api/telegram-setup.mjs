import {
  methodAllowed,
  optionalEnv,
  requestOrigin,
  requiredEnv,
  sendJson,
} from "../runtime/http.mjs";
import { telegramRequest } from "../runtime/telegram.mjs";
import { processTelegramUpdate } from "./telegram-webhook.mjs";

const isPreview = () => optionalEnv("VERCEL_ENV") === "preview";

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
  if (!isPreview()) return sendJson(response, 404, { ok: false });

  const action = String(request.body?.action || "discover");
  try {
    if (action === "discover") {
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
      requiredEnv("TELEGRAM_CHAT_ID_V1");
      requiredEnv("TELEGRAM_ALLOWED_USER_IDS_V1");
      const secretToken = requiredEnv("TELEGRAM_WEBHOOK_SECRET_V1");
      const origin = requestOrigin(request);
      if (!origin) return sendJson(response, 400, { ok: false, error: "origin_missing" });
      await telegramRequest("setWebhook", {
        url: `${origin}/api/telegram-webhook`,
        secret_token: secretToken,
        allowed_updates: ["message", "callback_query"],
        drop_pending_updates: false,
      });
      return sendJson(response, 200, { ok: true, registered: true });
    }

    if (action === "poll") {
      await telegramRequest("deleteWebhook", { drop_pending_updates: false });
      const updates = await telegramRequest("getUpdates", {
        timeout: 0,
        limit: 100,
        allowed_updates: ["message", "callback_query"],
      });
      let processed = 0;
      let failed = 0;
      for (const update of updates) {
        try {
          const result = await processTelegramUpdate(update);
          if (result.ok && !result.duplicate) processed += 1;
        } catch {
          failed += 1;
        }
      }
      if (updates.length) {
        const offset = Math.max(...updates.map((update) => Number(update.update_id))) + 1;
        await telegramRequest("getUpdates", {
          offset,
          timeout: 0,
          limit: 1,
          allowed_updates: ["message", "callback_query"],
        });
      }
      return sendJson(response, failed ? 503 : 200, {
        ok: failed === 0,
        processed,
        failed,
      });
    }

    return sendJson(response, 400, { ok: false, error: "unsupported_action" });
  } catch {
    return sendJson(response, 503, { ok: false, error: "telegram_setup_failed" });
  }
}
