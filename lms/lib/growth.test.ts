import { test } from "node:test";
import assert from "node:assert/strict";
import type { CheckRow } from "./affiliate-checks.ts";
import { contactGaps } from "./contact-rules.ts";
import { growthIdeas } from "./growth.ts";

let id = 0;
const row = (o: Partial<CheckRow> & { n?: number }): CheckRow => {
  const { n = 1000, ...rest } = o;
  return { id: ++id, number: `R${id}`, side: "SALES", status: "APPROVED", campaignId: 1, month: "2026-11", geo: "IN", currency: "USD", publisherId: null, platform: null, offerModel: "CPI",
    totalConversions: n, approvedConversions: n, amount: 1, netAmount: 1, approvedAmount: null, invoiceNumber: null, files: 1, ownerId: 1, revision: 0,
    clientId: 1, client: "Alpha", campaign: "Alpha IN", publisher: null, createdOn: "2026-12-05", ...rest } as CheckRow;
};
const TODAY = "2026-12-22";
const kinds = (...rows: CheckRow[]) => growthIdeas(rows, TODAY).map((i) => `${i.client}: ${i.kind}`);

test("more volume: only real growth, well approved, in the same currency", () => {
  const oct = row({ month: "2026-10", n: 800 });
  const [i] = growthIdeas([oct, row({})], TODAY);
  assert.equal(i.kind, "Ask for more volume");
  assert.match(i.why, /from 800 in 2026-10 to 1,000 in 2026-11, up 25%, with 100% approved/);
  assert.deepEqual(kinds(row({ month: "2026-10", n: 900 }), row({})), []); // up 11%
  assert.deepEqual(kinds(oct, row({ totalConversions: 2000 })), []); // half rejected
  assert.deepEqual(kinds(row({ month: "2026-10", n: 10 }), row({ n: 90 })), []); // too small
  assert.deepEqual(kinds(oct, row({ currency: "INR", n: 5000 }), row({ n: 800 })), []);
  assert.deepEqual(kinds(oct, row({ status: "DRAFT" })), []);
  assert.deepEqual(kinds(oct, row({ side: "DELIVERY" })), []);
});

test("restart: quiet for two due months, not one", () => {
  assert.deepEqual(kinds(row({ month: "2026-09" })), ["Alpha: Restart a campaign"]);
  assert.deepEqual(kinds(row({ month: "2026-10" })), []);
  assert.deepEqual(kinds(row({ month: "2026-09", totalConversions: 3000 })), []);
});

test("new GEO: same offer model, not run already, and never names the other client", () => {
  const other = (o = {}) => row({ clientId: 2, client: "Beta", campaignId: 2, campaign: "Beta US", geo: "US", ...o });
  const ideas = growthIdeas([row({}), other()], TODAY);
  assert.deepEqual(ideas.map((i) => `${i.client}: ${i.about}`), ["Alpha: CPI in US", "Beta: CPI in IN"]);
  assert.ok(!ideas[0].why.includes("Beta"));
  assert.deepEqual(kinds(row({}), other({ offerModel: "CPS" })), []);
  assert.deepEqual(kinds(row({}), row({ geo: "US" }), other()).filter((k) => k.startsWith("Alpha")), []);
});

test("an open dispute holds a client's ideas back", () => {
  assert.deepEqual(kinds(row({ month: "2026-10", n: 800 }), row({}), row({ campaignId: 3, status: "DISPUTED" })), []);
});

test("contact gaps", () => {
  assert.deepEqual(contactGaps([], TODAY), ["No contacts saved."]);
  const all = [{ role: "DECISION_MAKER" as const, lastContact: "2026-11-07" }, { role: "FINANCE" as const, lastContact: null }];
  assert.deepEqual(contactGaps(all, TODAY), []); // 45 days
  assert.match(contactGaps(all, "2026-12-23")[0], /46 days \(last on 2026-11-07\)/);
  assert.equal(contactGaps([{ role: "DAY_TO_DAY", lastContact: null }], TODAY).length, 4);
});
