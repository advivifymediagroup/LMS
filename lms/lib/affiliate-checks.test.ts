import { test } from "node:test";
import assert from "node:assert/strict";
import { findIssues, missingClientReports, scorecard, type CheckRow } from "./affiliate-checks.ts";

let id = 0;
const row = (o: Partial<CheckRow>): CheckRow => {
  const r = { id: ++id, number: `R${id}`, side: "SALES", status: "APPROVED", campaignId: 1, month: "2026-11", geo: "IN", currency: "USD", publisherId: null, platform: null, offerModel: "CPI",
    totalConversions: 1000, approvedConversions: 1000, amount: 5000, netAmount: 5000, approvedAmount: null, invoiceNumber: null, files: 1, ownerId: 1, revision: 0, clientId: 1, createdOn: "2026-12-05", client: "Alpha", campaign: "IN", publisher: null, ...o } as CheckRow;
  return o.amount != null && o.netAmount == null ? { ...r, netAmount: o.amount } : r;
};
const pub = (o: Partial<CheckRow>) => row({ side: "DELIVERY", publisherId: 7, publisher: "Blue", amount: 2000, ...o });
const kinds = (rows: CheckRow[], o = {}) => findIssues(rows, { from: "2026-11", changePct: 30, ...o }).map((i) => i.key.split(":")[0]).sort();

test("steady months raise nothing", () => {
  assert.deepEqual(kinds([row({ month: "2026-10" }), pub({ month: "2026-10" }), row({}), pub({})]), []);
});

test("volume, approval rate and rate changes against the month before", () => {
  assert.deepEqual(kinds([row({ month: "2026-10" }), row({ approvedConversions: 600, amount: 3000 })]), ["approval", "volume"]);
  assert.deepEqual(kinds([row({ month: "2026-10" }), row({ amount: 4000 })]), ["rate"]);
  assert.deepEqual(kinds([row({ month: "2026-10" }), row({ approvedConversions: 710, totalConversions: 710, amount: 3550 })]), []); // 29%: under the limit
  assert.deepEqual(kinds([row({ month: "2026-10", totalConversions: 10, approvedConversions: 10, amount: 50 }), row({})]), []); // too few to compare
  assert.deepEqual(kinds([row({ month: "2026-07" }), row({ approvedConversions: 100, amount: 500 })]), []); // too long ago
  assert.deepEqual(kinds([row({ month: "2026-10", currency: "EUR" }), row({ approvedConversions: 100, amount: 500 })]), []); // different currency
});

test("duplicates, reused invoices, missing files", () => {
  assert.deepEqual(kinds([pub({}), pub({})]).filter((k) => k !== "norevenue"), ["duplicate"]); // only the later one
  assert.deepEqual(kinds([row({}), pub({ platform: "IOS" }), pub({ platform: "ANDROID", amount: 100 })]).includes("duplicate"), false);
  const reused = [row({}), pub({ month: "2026-10", invoiceNumber: "INV-1" }), pub({ invoiceNumber: " inv-1 " })];
  assert.deepEqual(kinds(reused), ["invoice"]);
  assert.deepEqual(kinds([row({ files: 0 })]), ["nofile"]);
});

test("drafts are checked only when asked for, and never compared against", () => {
  const d = row({ status: "DRAFT", approvedConversions: 100, amount: 500 });
  const old = row({ month: "2026-10" });
  assert.deepEqual(kinds([old, d]), []);
  assert.deepEqual(kinds([old, d], { drafts: [d.id] }), ["approval", "volume"]);
});

test("client against publisher: loss, falling margin, extra conversions, cost first", () => {
  assert.deepEqual(kinds([row({ amount: 1000 }), pub({ amount: 2000 })]), ["negative"]);
  assert.deepEqual(kinds([row({ month: "2026-10" }), pub({ month: "2026-10" }), row({}), pub({ amount: 2600, approvedConversions: 1200, totalConversions: 1200 })]), ["margin", "over"].sort());
  assert.deepEqual(kinds([row({ status: "SUBMITTED" }), pub({})]), ["norevenue"]);
  assert.ok(findIssues([row({ amount: 1000 }), pub({})], { from: "2026-11", changePct: 30 }).every((i) => i.side === "BOTH")); // money from both sides never goes to one team
});

test("missing client reports: only after the 10th, only if there was one before", () => {
  const rows = [row({ month: "2026-10" })];
  assert.equal(missingClientReports(rows, [1, 2], "2026-12-09").length, 0);
  assert.equal(missingClientReports(rows, [1, 2], "2026-12-10").length, 1);
  assert.equal(missingClientReports(rows, [], "2026-12-10").length, 0);
  assert.equal(missingClientReports([...rows, row({ status: "DRAFT" })], [1], "2026-12-10").length, 1);
  assert.equal(missingClientReports([...rows, row({})], [1], "2026-12-10").length, 0);
});

test("scorecard: rates, disputes and money per currency", () => {
  const rows = [pub({ month: "2026-05", approvedConversions: 900 }), pub({ approvedConversions: 500, status: "PAID" }), pub({ month: "2026-10", approvedConversions: 700, currency: "INR", amount: 70000 }), pub({ status: "DRAFT" }), row({})];
  const [s, ...rest] = scorecard(rows, "2026-07", "2026-01", new Set([rows[1].id]));
  assert.equal(rest.length, 0);
  assert.deepEqual([s.records, s.delivered, s.approved, s.approvalPct, s.previousApprovalPct, s.disputedRecords], [2, 2000, 1200, 60, 90, 1]);
  assert.deepEqual(s.money.map((m) => [m.currency, m.approvedCost, m.costPerApproved, m.due, m.paid]), [["USD", 2000, 4, 0, 2000], ["INR", 70000, 100, 70000, 0]]);
});
