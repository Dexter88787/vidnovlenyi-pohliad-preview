import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import {
  decryptText,
  encryptText,
  leadCode,
  leadIdFromCode,
  normalizePhone,
  safeUrl,
  sha256,
} from "../runtime/security.mjs";

test("normalizes supported E.164 phone numbers", () => {
  assert.equal(normalizePhone("+48 512 345 678"), "+48512345678");
  assert.equal(normalizePhone("+380 67 123 45 67"), "+380671234567");
  assert.throws(() => normalizePhone("+49 123"), /invalid_phone/);
});

test("encrypts and decrypts without placing plaintext in ciphertext", () => {
  const key = randomBytes(32).toString("base64");
  const encrypted = encryptText("+48512345678", key);
  assert.equal(decryptText(encrypted, key), "+48512345678");
  assert.doesNotMatch(encrypted.ciphertext, /512345678/);
});

test("creates stable identifiers and safe URLs", () => {
  assert.equal(sha256("x"), sha256("x"));
  assert.equal(leadCode(12), "LD-000012");
  assert.equal(leadIdFromCode("LD-000012"), 12);
  assert.equal(safeUrl("https://example.com/path?phone=1", "https://example.com"), "https://example.com/path");
  assert.equal(safeUrl("https://evil.example/path", "https://example.com"), "");
});
