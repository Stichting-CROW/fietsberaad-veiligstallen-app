import assert from "node:assert/strict";
import test from "node:test";
import { isPassHistoryEnabled } from "./fms-write-policy";

test("pass history is on for acceptance and next dev, off for production builds", () => {
  assert.equal(isPassHistoryEnabled({ NODE_ENV: "production", NEXT_PUBLIC_APP_ENV: "acceptance" }), true);
  assert.equal(isPassHistoryEnabled({ NODE_ENV: "development" }), true);
  assert.equal(isPassHistoryEnabled({ NODE_ENV: "production", NEXT_PUBLIC_APP_ENV: "production" }), false);
  assert.equal(isPassHistoryEnabled({ NODE_ENV: "production" }), false);
});
