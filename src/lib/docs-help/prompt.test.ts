import assert from "node:assert/strict";
import test from "node:test";
import { isDocSpecId, requireDocSpecId } from "./options";
import { docsHelpPrompt, docsHelpSwaggerUrl } from "./prompt";

test("unknown spec ids are rejected", () => {
  assert.equal(isDocSpecId("fms-api-v4"), true);
  assert.equal(isDocSpecId("https://evil.example/spec"), false);
  assert.equal(isDocSpecId("../fms-api-v4"), false);
  assert.throws(() => requireDocSpecId("nope"), /unknown spec/);
});

test("the copied prompt uses /docs/api and asks before writing code", () => {
  assert.equal(docsHelpSwaggerUrl("fms-api-v4"), "/docs/api/fms");
  assert.equal(docsHelpSwaggerUrl("reporting-api-v4"), "/docs/api/reporting/v4");
  assert.equal(docsHelpSwaggerUrl("fms-api"), "/docs/api/migratie");
  const prompt = docsHelpPrompt("Hoe haal ik één stalling op?", "fms-api-v4");
  assert.match(prompt, /niet ophalen: \/docs\/api\/fms/);
  assert.match(prompt, /GET \/api\/fms\/v4\/servertime — Server tijd/);
  assert.match(prompt, /GET \/api\/fms\/v4\/citycodes —/);
  assert.equal(prompt.includes("/api/docs"), false);
  assert.equal(prompt.includes("ligfiets / tandem"), false);
  assert.equal(prompt.includes("azurewebsites.net"), false);
  assert.equal(prompt.includes("/test/fms-api-docs"), false);
  assert.match(prompt, /Schrijf pas code nadat ik ja zeg/);
  assert.match(prompt, /Hoe haal ik één stalling op\?/);
});
