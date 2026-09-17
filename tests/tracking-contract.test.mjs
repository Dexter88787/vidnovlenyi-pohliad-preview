import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Pixel is consent-gated while signed entry uses visible delayed CAPI", async () => {
  const runtime = await readFile(new URL("../client-runtime.js", import.meta.url), "utf8")
    .catch(() => readFile(new URL("../index.html", import.meta.url), "utf8"));
  const template = await readFile(new URL("../template.html", import.meta.url), "utf8")
    .catch(() => readFile(new URL("../index.html", import.meta.url), "utf8"));
  assert.match(runtime, /readMetaChoice\(\) !== "allowed"/);
  assert.match(runtime, /document\.visibilityState === "visible"/);
  assert.match(runtime, /1_200/);
  assert.match(runtime, /viewContentEventId/);
  assert.match(runtime, /history\.replaceState/);
  assert.match(template, /data-meta-allow/);
  assert.match(template, /data-meta-essential/);
  assert.match(template, /Налаштування Meta-аналітики/);
});
