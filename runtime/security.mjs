import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

const PHONE_RULES = [
  { prefix: "+48", digits: 11 },
  { prefix: "+380", digits: 12 },
];

export const normalizePhone = (value) => {
  const normalized = `+${String(value || "").replace(/\D/g, "")}`;
  const rule = PHONE_RULES.find(({ prefix, digits }) => normalized.startsWith(prefix) && normalized.length === digits + 1);
  if (!rule) throw new Error("invalid_phone");
  return normalized;
};

export const sha256 = (value) => createHash("sha256").update(String(value)).digest("hex");

export const hmacSha256 = (value, secret) => {
  if (!secret) throw new Error("missing_hash_secret");
  return createHmac("sha256", secret).update(String(value)).digest("hex");
};

const encryptionKey = (encodedKey) => {
  if (!encodedKey) throw new Error("missing_encryption_key");
  const key = Buffer.from(encodedKey, "base64");
  if (key.length !== 32) throw new Error("invalid_encryption_key");
  return key;
};

export const encryptText = (plaintext, encodedKey) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(encodedKey), iv);
  const ciphertext = Buffer.concat([cipher.update(String(plaintext), "utf8"), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
};

export const decryptText = ({ ciphertext, iv, tag }, encodedKey) => {
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(encodedKey), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
};

export const safeEqual = (left, right) => {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  return a.length === b.length && timingSafeEqual(a, b);
};

export const safeText = (value, maxLength = 180) => String(value || "")
  .replace(/[\u0000-\u001f\u007f]/g, "")
  .trim()
  .slice(0, maxLength);

export const safeUrl = (value, expectedOrigin = "") => {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:") return "";
    if (expectedOrigin && url.origin !== expectedOrigin) return "";
    return `${url.origin}${url.pathname}`;
  } catch {
    return "";
  }
};

export const leadCode = (id) => `LD-${String(id).padStart(6, "0")}`;
export const leadIdFromCode = (value) => {
  const match = /^LD-(\d{1,12})$/i.exec(String(value || "").trim());
  return match ? Number(match[1]) : null;
};
