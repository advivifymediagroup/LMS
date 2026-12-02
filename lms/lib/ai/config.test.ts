import { test } from "node:test";
import assert from "node:assert/strict";
import { blockedReason, costUsd, monthStart } from "./config.ts";

test("costUsd prices each token kind; unknown models use the main model's price", () => {
  const u = { input: 1_000_000, output: 100_000, cacheRead: 1_000_000, cacheWrite: 100_000 };
  // 4 + 2 + 0.2 + 0.5
  assert.equal(costUsd("claude-opus-5-5", u).toFixed(4), "6.7000");
  assert.equal(costUsd("some-fallback-model", u), costUsd("claude-opus-5-5", u));
});

test("blockedReason: no key or switched off, then cap, else open", () => {
  const ok = { hasKey: true, enabled: true, spentUsd: 1, capUsd: 10 };
  assert.equal(blockedReason(ok), null);
  assert.match(blockedReason({ ...ok, hasKey: false })!, /switched off/);
  assert.match(blockedReason({ ...ok, enabled: false })!, /switched off/);
  assert.match(blockedReason({ ...ok, spentUsd: 10 })!, /monthly limit/);
});

test("monthStart is the first of the month in UTC", () => {
  assert.equal(monthStart(new Date("2026-12-02T10:00:00Z")).toISOString(), "2026-12-01T00:00:00.000Z");
});
