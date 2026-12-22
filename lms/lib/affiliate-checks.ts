// Campaign watch rules: what looks unusual in the validations, and the publisher scorecard sums.
// Pure (tests load it directly). A flag means "someone should look", never "this is wrong".
import { bucket, counted, payment, reconcile, shiftMonth, type MoneyRow, type RecRow, type Side } from "./affiliate-rules.ts";

export type CheckRow = MoneyRow & {
  id: number; number: string; platform: string | null; offerModel: string; totalConversions: number;
  /** Before deductions. */
  amount: number;
  invoiceNumber: string | null; files: number; ownerId: number; revision: number;
  clientId: number; client: string; campaign: string; publisher: string | null;
  /** Day the record was entered in the portal. */
  createdOn: string;
};
export type Issue = {
  /** Stable while the issue lasts, so it's announced once. */
  key: string;
  /** Whose records it's drawn from. BOTH compares client and publisher money: only for people who see margins. */
  side: Side | "BOTH";
  high: boolean;
  recordId: number | null; ownerId: number | null; campaignId: number; month: string;
  label: string; title: string; detail: string;
};

const MIN_CONVERSIONS = 50; // smaller numbers swing too much to compare
const APPROVAL_POINTS = 20;
const RATE_PCT = 10;
const MARGIN_POINTS = 10;
const OVER_PCT = 5;
const LOOK_BACK = 3; // months to look back for an earlier record to compare with
const MISSING_FROM_DAY = 10; // clients get until this day to send last month's validation

const pctOf = (a: number, b: number) => (b ? (a / b) * 100 : 0);
const r1 = (n: number) => Math.round(n * 10) / 10;
const money = (n: number, c: string) => `${(Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${c}`;
const int = (n: number) => n.toLocaleString("en-US");
/** Records that should be comparable month to month. */
const series = (r: CheckRow) => [r.side, r.campaignId, r.publisherId, r.geo, r.platform, r.offerModel, r.currency].join("|");

/**
 * `rows` are the records from `from` minus LOOK_BACK months on; issues are raised for months from `from`.
 * Drafts are checked only if their id is in `drafts` (the record page), and are never compared against.
 */
export function findIssues(rows: CheckRow[], o: { from: string; changePct: number; drafts?: number[] }): Issue[] {
  const out: Issue[] = [];
  const real = rows.filter((r) => r.status !== "DRAFT");
  const bySeries = Map.groupBy(real, series);

  for (const r of rows) {
    if (r.month < o.from || (r.status === "DRAFT" && !o.drafts?.includes(r.id))) continue;
    const flag = (kind: string, title: string, detail: string, high = false) =>
      out.push({ key: `${kind}:${r.id}`, side: r.side, high, recordId: r.id, ownerId: r.ownerId, campaignId: r.campaignId, month: r.month,
        label: [r.number, r.client, r.campaign, r.publisher, r.month].filter(Boolean).join(" · "), title, detail });
    const mates = bySeries.get(series(r)) ?? [];

    const twin = mates.find((x) => x.month === r.month && x.id !== r.id && (x.id < r.id || r.status === "DRAFT"));
    if (twin) flag("duplicate", "Possible duplicate", `${twin.number} covers the same campaign, ${r.side === "DELIVERY" ? "publisher, " : ""}month, GEO, platform and currency.`, true);
    if (r.side === "DELIVERY" && r.invoiceNumber) {
      const inv = r.invoiceNumber.trim().toLowerCase();
      const same = real.find((x) => x.id !== r.id && x.side === "DELIVERY" && x.publisherId === r.publisherId && x.month < r.month && x.invoiceNumber?.trim().toLowerCase() === inv);
      if (same) flag("invoice", "Invoice number used before", `Invoice ${r.invoiceNumber} is already on ${same.number} for ${same.month}.`, true);
    }
    if (!r.files && r.status !== "DRAFT") flag("nofile", "No report attached", "No validation report or invoice file is attached to this record.");

    // Compare with the latest earlier month in the same series (summed, if it has several records).
    const prevMonth = mates.filter((x) => x.month < r.month && x.month >= shiftMonth(r.month, -LOOK_BACK)).map((x) => x.month).sort().at(-1);
    if (!prevMonth || twin) continue;
    const prev = mates.filter((x) => x.month === prevMonth);
    const sum = (f: (x: CheckRow) => number) => prev.reduce((n, x) => n + f(x), 0);
    const was = { total: sum((x) => x.totalConversions), approved: sum((x) => x.approvedConversions), amount: sum((x) => x.amount) };
    if (was.approved >= MIN_CONVERSIONS) {
      const change = pctOf(r.approvedConversions - was.approved, was.approved);
      if (Math.abs(change) >= o.changePct)
        flag("volume", change < 0 ? "Approved conversions fell" : "Approved conversions jumped", `${int(was.approved)} in ${prevMonth} to ${int(r.approvedConversions)} in ${r.month} (${change > 0 ? "+" : ""}${r1(change)}%).`, change < 0);
    }
    if (was.total >= MIN_CONVERSIONS && r.totalConversions >= MIN_CONVERSIONS) {
      const a = pctOf(was.approved, was.total), b = pctOf(r.approvedConversions, r.totalConversions);
      if (Math.abs(b - a) >= APPROVAL_POINTS) flag("approval", b < a ? "Approval rate dropped" : "Approval rate rose", `${r1(a)}% approved in ${prevMonth}, ${r1(b)}% in ${r.month}.`, b < a);
    }
    if (was.approved && was.amount && r.approvedConversions) {
      const a = was.amount / was.approved, b = r.amount / r.approvedConversions;
      const change = pctOf(b - a, a);
      if (Math.abs(change) >= RATE_PCT) flag("rate", r.side === "SALES" ? "Client rate changed" : "Payout rate changed", `${money(a, r.currency)} per approved conversion in ${prevMonth}, ${money(b, r.currency)} in ${r.month}.`, r.side === "SALES" ? change < 0 : change > 0);
    }
  }

  // Client against publisher, per campaign, month, GEO and currency.
  const recs = reconcile(real);
  const recKey = (g: Pick<RecRow, "campaignId" | "geo" | "currency">, month: string) => `${g.campaignId}|${month}|${g.geo}|${g.currency}`;
  const byKey = new Map(recs.map((g) => [recKey(g, g.month), g]));
  const names = new Map(rows.map((r) => [r.campaignId, `${r.client} · ${r.campaign}`]));
  for (const g of recs) {
    if (g.month < o.from) continue;
    const flag = (kind: string, title: string, detail: string, high = false) =>
      out.push({ key: `${kind}:${recKey(g, g.month)}`, side: "BOTH", high, recordId: null, ownerId: null, campaignId: g.campaignId, month: g.month, label: `${names.get(g.campaignId)} · ${g.geo} · ${g.month}`, title, detail });
    const { revenue, cost } = g;
    if (cost.approved && !revenue.approved)
      flag("norevenue", "Publisher cost approved before client revenue", `${money(cost.approved, g.currency)} is approved for publishers and no client revenue is approved yet (${money(revenue.pending + revenue.disputed, g.currency)} still open).`);
    else if (g.margin < 0) flag("negative", "Negative margin", `Approved revenue ${money(revenue.approved, g.currency)}, publisher cost ${money(cost.approved, g.currency)}, margin ${money(g.margin, g.currency)}.`, true);
    else if (cost.approved) {
      const p = byKey.get(recKey(g, shiftMonth(g.month, -1)));
      if (p?.cost.approved && p.marginPct != null && g.marginPct != null && p.marginPct - g.marginPct >= MARGIN_POINTS)
        flag("margin", "Margin fell", `${p.marginPct}% in ${p.month}, ${g.marginPct}% in ${g.month}.`, true);
    }
    if (g.clientConv && g.publisherConv > g.clientConv * (1 + OVER_PCT / 100))
      flag("over", "Paying for more conversions than the client approved", `Client approved ${int(g.clientConv)}; publishers are approved for ${int(g.publisherConv)} (${int(g.publisherConv - g.clientConv)} more).`, true);
  }
  return out.sort((x, y) => Number(y.high) - Number(x.high) || Number(y.side === "BOTH") - Number(x.side === "BOTH") || y.month.localeCompare(x.month) || x.label.localeCompare(y.label));
}

/** Active campaigns whose client sent a validation for the month before last but nothing for last month, once it's due. */
export function missingClientReports(rows: CheckRow[], activeCampaigns: number[], today: string): Issue[] {
  if (Number(today.slice(8, 10)) < MISSING_FROM_DAY) return [];
  const month = shiftMonth(today.slice(0, 7), -1), before = shiftMonth(month, -1);
  const sales = rows.filter((r) => r.side === "SALES" && r.status !== "DRAFT");
  return activeCampaigns.flatMap((id) => {
    const last = sales.find((r) => r.campaignId === id && r.month === before);
    if (!last || sales.some((r) => r.campaignId === id && r.month === month)) return [];
    return [{ key: `missing:${id}:${month}`, side: "SALES" as const, high: false, recordId: null, ownerId: last.ownerId, campaignId: id, month,
      label: `${last.client} · ${last.campaign} · ${month}`, title: "No client validation yet", detail: `The client's ${before} validation is in the portal, but nothing has been submitted for ${month}.` }];
  });
}

export type Score = {
  publisherId: number; name: string; records: number; delivered: number; approved: number;
  approvalPct: number | null; previousApprovalPct: number | null; disputedRecords: number; revisedRecords: number;
  money: { currency: string; approvedCost: number; costPerApproved: number | null; due: number; paid: number }[];
};

/** One row per publisher for months `from`..`to`, with the approval rate of the equally long period before. Drafts don't count. */
export function scorecard(rows: CheckRow[], from: string, previousFrom: string, disputed: Set<number>): Score[] {
  const by = Map.groupBy(rows.filter((r) => r.side === "DELIVERY" && r.publisherId != null && r.status !== "DRAFT"), (r) => r.publisherId!);
  const cents = (n: number) => Math.round(n * 100) / 100;
  return [...by].flatMap(([publisherId, all]) => {
    const now = all.filter((r) => r.month >= from);
    if (!now.length) return [];
    const rate = (list: CheckRow[]) => {
      const total = list.reduce((n, r) => n + r.totalConversions, 0);
      return total ? r1(pctOf(list.reduce((n, r) => n + r.approvedConversions, 0), total)) : null;
    };
    const money = [...Map.groupBy(now, (r) => r.currency)].map(([currency, list]) => {
      const ok = list.filter((r) => bucket(r.side, r.status) === "approved");
      const sum = (l: CheckRow[]) => cents(l.reduce((n, r) => n + counted(r), 0));
      const conv = ok.reduce((n, r) => n + r.approvedConversions, 0);
      return { currency, approvedCost: sum(ok), costPerApproved: conv ? cents(sum(ok) / conv) : null, due: sum(ok.filter((r) => payment(r.status) === "due")), paid: sum(ok.filter((r) => payment(r.status) === "paid")) };
    });
    return [{
      publisherId, name: now[0].publisher ?? "?", records: now.length,
      delivered: now.reduce((n, r) => n + r.totalConversions, 0), approved: now.reduce((n, r) => n + r.approvedConversions, 0),
      approvalPct: rate(now), previousApprovalPct: rate(all.filter((r) => r.month < from && r.month >= previousFrom)),
      disputedRecords: now.filter((r) => r.status === "DISPUTED" || disputed.has(r.id)).length, revisedRecords: now.filter((r) => r.revision > 0).length, money,
    }];
  }).sort((x, y) => (x.approvalPct ?? 101) - (y.approvalPct ?? 101) || x.name.localeCompare(y.name));
}
