import assert from "node:assert/strict";
import test from "node:test";
import handler from "../api/public-config.mjs";

const call = async () => {
  const headers = new Map();
  let statusCode;
  let body;
  const response = {
    setHeader: (name, value) => headers.set(name, value),
    status: (status) => ({ json: (value) => { statusCode = status; body = value; } }),
  };
  await handler({ method: "GET" }, response);
  return { statusCode, body, headers };
};

const restoreEnv = (name, value) => {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
};

test("exposes Pixel configuration without starting browser tracking", async () => {
  const previousPixel = process.env.META_PIXEL_ID_V1;
  process.env.META_PIXEL_ID_V1 = "test-public-id";
  const result = await call();
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.tracking_enabled, true);
  assert.equal(result.body.pixel_id, "test-public-id");
  restoreEnv("META_PIXEL_ID_V1", previousPixel);
});

test("does not expose CAPI token in public config", async () => {
  const previousPixel = process.env.META_PIXEL_ID_V1;
  const previousToken = process.env.META_CAPI_ACCESS_TOKEN_V1;
  process.env.META_PIXEL_ID_V1 = "test-public-id";
  process.env.META_CAPI_ACCESS_TOKEN_V1 = "must-not-leak";
  const result = await call();
  assert.equal(result.body.tracking_enabled, true);
  assert.equal(result.body.pixel_id, "test-public-id");
  assert.doesNotMatch(JSON.stringify(result.body), /must-not-leak/);
  restoreEnv("META_PIXEL_ID_V1", previousPixel);
  restoreEnv("META_CAPI_ACCESS_TOKEN_V1", previousToken);
});
