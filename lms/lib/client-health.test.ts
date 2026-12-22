import { test } from "node:test";
import assert from "node:assert/strict";
import type { CheckRow } from "./affiliate-checks.ts";
import { healthWindow, scoreClients, type InvoiceRow } from "./client-health.ts";

let id = 0;
const row = (o: Partial<CheckRow>): CheckRow => {
  const month = o.month ?? "2026-11", n = Number(month.slice(5)) + 1;
  const r = { id: ++id, number: `R${id}`, side: "SALES", status: "APPROVED", campaignId: 1, month, geo: "IN", currency: "USD", publisherId: null, platform: null, offerModel: "CPI",
    totalConversions: 1000, approvedConversions: 1000, amount: 5000, netAmount: 5000, approvedAmount: null, invoiceNumber: null, files: 1, ownerId: 1, revision: 0,
    clientId: 1, client: "Alpha Ltd", campaign: "IN", publisher: null, createdOn: `2026-${String(n).padStart(2, "0")}-05`, ...o };
  return { ...r, netAmount: o.netAmount ?? r.amount } as CheckRow;
};
const months = ["2026-09", "2026-10", "2026-11"];
const steady = () => months.flatMap((month) => [row({ month }), row({ month, side: "DELIVERY", publisherId: 7, amount: 2000 })]);
const TODAY = "2026-12-22";
const score = (rows: CheckRow[], invoices: InvoiceRow[] = [], disputed: number[] = [], today = TODAY) =>
  scoreClients([{ id: 1, name: "Alpha Ltd", activeCampaigns: [1] }], rows, invoices, new Set(disputed), today)[0];
const factor = (h: ReturnType<typeof score>, name: string) => h.factors.find((f) => f.name === name)!;

test("a month counts only once it's due", () => {
  assert.deepEqual(healthWindow("2026-12-09"), { from: "2026-08", to: "2026-10" });
  assert.deepEqual(healthWindow("2026-12-10"), { from: "2026-09", to: "2026-11" });
});

test("a steady client is healthy; one without records has no score", () => {
  const h = score(steady());
  assert.equal(h.level, "HEALTHY");
  assert.equal(h.score, 100);
  assert.equal(factor(h, "Payments").score, null); // no invoices: left out, not punished
  assert.deepEqual([score([]).level, score([]).score], ["NO_DATA", null]);
  assert.equal(score([row({ status: "DRAFT" })]).level, "NO_DATA");
});

test("missing and late months; old data loaded later isn't late", () => {
  assert.equal(factor(score(steady().filter((r) => r.month !== "2026-11")), "Reporting").score!.toFixed(2), "0.67");
  assert.equal(factor(score([row({ createdOn: "2026-12-11" })]), "Reporting").score, 0.5);
  assert.equal(factor(score([row({ createdOn: "2026-12-10" })]), "Reporting").score, 1);
  assert.equal(factor(score([row({ month: "2026-09", createdOn: "2026-12-20" }), row({ month: "2026-10" }), row({})]), "Reporting").score, 1);
});

test("a client that goes silent is at risk", () => {
  assert.equal(score([row({ month: "2026-07" }), row({ month: "2026-08" })]).level, "AT_RISK");
});

test("disputes count even after they're settled; partial approvals count half", () => {
  const rows = [row({ month: "2026-10" }), row({ status: "PARTIALLY_APPROVED", approvedAmount: 4900 })];
  assert.equal(factor(score(rows), "Disputes").score, 0.75);
  assert.equal(factor(score(rows, [], [rows[0].id]), "Disputes").score, 0.25);
});

test("payments: on time, late, overdue; matched on name; not due yet is ignored", () => {
  const inv = (o: Partial<InvoiceRow>): InvoiceRow => ({ client: " alpha  LTD.", status: "PAID", dueDate: "2026-11-01", paidDate: "2026-11-01", ...o });
  const p = (...i: InvoiceRow[]) => factor(score(steady(), i), "Payments").score;
  assert.equal(p(inv({})), 1);
  assert.equal(p(inv({ paidDate: "2026-11-20" })), 0.5);
  assert.equal(p(inv({ status: "SENT", paidDate: null })), 0);
  assert.equal(p(inv({ status: "SENT", paidDate: null, dueDate: "2027-01-10" })), null);
  assert.equal(p(inv({ client: "Beta" })), null);
  assert.equal(p(inv({ dueDate: "2025-01-01", paidDate: "2025-06-01" })), null); // long past
});

test("revenue fall and margin; an unfinished month isn't a margin fall; currencies stay apart", () => {
  const f = (...rows: CheckRow[]) => factor(score(rows), "Revenue and margin").score;
  const oct = [row({ month: "2026-10" }), row({ month: "2026-10", side: "DELIVERY", amount: 2000 })];
  assert.equal(f(...oct, row({ amount: 3750 })), 0.5); // down 25%
  assert.equal(f(...oct, row({}), row({ side: "DELIVERY", amount: 6000 })), 0); // loss
  assert.equal(f(...oct, row({}), row({ side: "DELIVERY", amount: 2600 })), 0.5); // 60% to 48%
  assert.equal(f(...oct, row({}), row({ side: "DELIVERY", amount: 6000, status: "SUBMITTED" })), 1);
  assert.equal(f(...oct, row({ status: "SUBMITTED" })), 1);
  assert.equal(f(...oct, row({ currency: "EUR", amount: 1 })), 1);
});

test("one bad check caps the level, two make it at risk", () => {
  const overdue: InvoiceRow = { client: "Alpha Ltd", status: "SENT", dueDate: "2026-10-01", paidDate: null };
  const one = score(steady(), [overdue]);
  assert.deepEqual([one.score, one.level], [75, "WATCH"]);
  const rows = steady();
  assert.equal(score(rows, [overdue], rows.map((r) => r.id)).level, "AT_RISK");
});
