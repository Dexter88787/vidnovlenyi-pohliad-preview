#!/usr/bin/env node

import { createMetaEntryToken } from "../runtime/meta-entry.mjs";

const options = Object.fromEntries(process.argv.slice(2).map((item) => {
  const [key, ...rest] = item.replace(/^--/, "").split("=");
  return [key, rest.join("=")];
}));
const origin = String(process.env.PUBLIC_SITE_ORIGIN_V1 || "").replace(/\/$/, "");
const secret = process.env.META_ENTRY_TOKEN_SECRET_V1 || "";
const source = options.source || "consented-offer";
const days = Number(options.days || 30);
const next = options.next || "/";
if (!origin.startsWith("https://")) throw new Error("PUBLIC_SITE_ORIGIN_V1 must be an https origin");
if (!Number.isInteger(days) || days < 1 || days > 90) throw new Error("--days must be between 1 and 90");
const token = createMetaEntryToken({
  source,
  expiresAt: Math.floor(Date.now() / 1000) + days * 24 * 60 * 60,
}, secret);
const url = new URL("/api/meta-entry", origin);
url.searchParams.set("token", token);
url.searchParams.set("next", next);
console.log(url.href);
