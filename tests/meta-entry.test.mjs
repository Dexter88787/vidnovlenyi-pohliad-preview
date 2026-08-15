import assert from "node:assert/strict";
import test from "node:test";
import handler from "../api/meta-entry.mjs";
import { createMetaEntryToken, metaEntryCookie, verifyMetaEntryToken } from "../runtime/meta-entry.mjs";

const SECRET = "test-only-secret-with-at-least-32-characters";
const NOW = 1_800_000_000;

test("creates an expiring, tamper-evident token without PII", () => {
  const token = createMetaEntryToken({ source: "consented-offer", expiresAt: NOW + 3_600 }, SECRET, NOW);
  assert.deepEqual(verifyMetaEntryToken(token, SECRET, NOW), { source: "consented-offer", expiresAt: NOW + 3_600 });
  assert.equal(verifyMetaEntryToken(`${token}x`, SECRET, NOW), null);
  assert.equal(verifyMetaEntryToken(token, SECRET, NOW + 3_601), null);
  assert.doesNotMatch(token, /@|\+48|phone|email/i);
});
test("creates a secure HttpOnly consent cookie", () => {
  const token = createMetaEntryToken({ source: "consented-offer", expiresAt: NOW + 3_600 }, SECRET, NOW);
  const cookie = metaEntryCookie(token, NOW + 3_600, NOW);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Lax/);
  assert.doesNotMatch(cookie, /phone|email/i);
});

test("entry endpoint validates token, sets cookie and removes token from redirect", async () => {
  const previous = process.env.META_ENTRY_TOKEN_SECRET_V1;
  process.env.META_ENTRY_TOKEN_SECRET_V1 = SECRET;
  const now = Math.floor(Date.now() / 1000);
  const token = createMetaEntryToken({ source: "consented-offer", expiresAt: now + 3_600 }, SECRET, now);
  const headers = new Map();
  let redirect;
  const response = {
    setHeader: (name, value) => headers.set(name, value),
    status: () => ({ send: () => {} }),
    redirect: (status, location) => { redirect = { status, location }; },
  };
  await handler({ method: "GET", url: `/api/meta-entry?token=${encodeURIComponent(token)}&next=${encodeURIComponent("/?utm_source=meta")}`, headers: { host: "landing.example" } }, response);
  assert.equal(redirect.status, 302);
  assert.equal(redirect.location, "/?utm_source=meta&meta_entry=1");
  assert.match(headers.get("Set-Cookie"), /anna_meta_entry=/);
  assert.doesNotMatch(redirect.location, /token=/);
  if (previous === undefined) delete process.env.META_ENTRY_TOKEN_SECRET_V1;
  else process.env.META_ENTRY_TOKEN_SECRET_V1 = previous;
});
