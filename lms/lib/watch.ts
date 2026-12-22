// Campaign watch, publisher scorecard and campaign explainer: loads the records the rules in affiliate-checks.ts work on.
import type { Prisma } from "@prisma/client";
import { type AffiliateAccess, canViewSide } from "./affiliate";
import { type CheckRow, type Issue, findIssues, missingClientReports, scorecard } from "./affiliate-checks";
import { counted, type RecRow, reconcile, SIDES, shiftMonth, STATUS_LABEL } from "./affiliate-rules";
import { db } from "./db";
import { FINANCE_TEAM } from "./finance";
import { companyHour, getSetting } from "./leave";
import { toIso } from "./leave-days";
import { notify } from "./notifications";

const WATCH_MONTHS = 3; // validation months the watch covers, counting this one back
const LOOK_BACK = 3;

// ponytail: loads the months into memory, like the overview page; aggregate in SQL past tens of thousands of records.
export async function checkRows(where: Prisma.ValidationWhereInput): Promise<CheckRow[]> {
  const rows = await db.validation.findMany({ where, include: { campaign: { include: { advertiser: true } }, publisher: true, _count: { select: { files: true } } }, orderBy: { id: "asc" }, take: 20000 });
  return rows.map((v) => ({
    id: v.id, number: v.number, side: v.side, status: v.status, campaignId: v.campaignId, month: v.month, geo: v.geo, currency: v.currency, publisherId: v.publisherId,
    platform: v.platform, offerModel: v.offerModel, totalConversions: v.totalConversions, approvedConversions: v.approvedConversions,
    amount: Number(v.amount), netAmount: Number(v.netAmount), approvedAmount: v.approvedAmount == null ? null : Number(v.approvedAmount),
    invoiceNumber: v.invoiceNumber, files: v._count.files, ownerId: v.createdById, revision: v.revision,
    clientId: v.campaign.advertiserId, createdOn: toIso(v.createdAt),
    client: v.campaign.advertiser.name, campaign: v.campaign.name, publisher: v.publisher?.name ?? null,
  }));
}

export const changePct = async () => Number(await getSetting("watchChangePct", 30)) || 30;

/** Everything worth a look right now, for every side. Always narrow with `visibleIssues` before showing it to someone. */
async function allIssues(today: string) {
  const from = shiftMonth(today.slice(0, 7), 1 - WATCH_MONTHS);
  const [rows, active, pct] = await Promise.all([
    checkRows({ month: { gte: shiftMonth(from, -LOOK_BACK) } }),
    db.campaign.findMany({ where: { active: true, advertiser: { active: true } }, select: { id: true } }),
    changePct(),
  ]);
  return { from, issues: [...findIssues(rows, { from, changePct: pct }), ...missingClientReports(rows, active.map((c) => c.id), today)] };
}

export const seesMargins = (a: AffiliateAccess) => a.admin || a.finance || a.leadership;
const canSee = (a: AffiliateAccess, i: Issue) => (i.side === "BOTH" ? seesMargins(a) : canViewSide(a, i.side));

export async function visibleIssues(a: AffiliateAccess, today: string) {
  const { from, issues } = await allIssues(today);
  return { from, issues: issues.filter((i) => canSee(a, i)) };
}

/** Checks on one record, drafts included, for its page. Compares only records on its own side. */
export async function recordIssues(v: { id: number; side: "SALES" | "DELIVERY"; month: string; campaignId: number; publisherId: number | null }) {
  const rows = await checkRows({
    side: v.side,
    OR: [{ campaignId: v.campaignId, month: { gte: shiftMonth(v.month, -LOOK_BACK), lte: v.month } }, ...(v.publisherId ? [{ publisherId: v.publisherId, invoiceNumber: { not: null }, month: { lte: v.month } }] : [])],
  });
  return findIssues(rows, { from: v.month, changePct: await changePct(), drafts: [v.id] }).filter((i) => i.recordId === v.id);
}

export const issueHref = (i: Issue) =>
  i.recordId && i.side !== "BOTH" ? `/affiliate/${SIDES[i.side].slug}/${i.recordId}` : i.side === "BOTH" ? `/affiliate/overview?month=${i.month}&campaign=${i.campaignId}` : `/affiliate/sales?month=${i.month}`;

/**
 * Once a day from 9:00 company time: one bell notification per person with what's new since the last run.
 * Finance hears about everything, Leadership about margins, Sales and Delivery about their own records.
 */
export async function runCampaignWatch(today: string, force = false) {
  const last = await getSetting<{ date: string; keys: string[] } | null>("campaignWatch", null);
  if (!force && ((await companyHour()) < 9 || last?.date === today)) return 0;
  const { issues } = await allIssues(today);
  const known = new Set(last?.keys);
  // A missing file is common and minor: shown on the page and the record, not worth a notification.
  const fresh = issues.filter((i) => !known.has(i.key) && !i.key.startsWith("nofile:"));
  let sent = 0;
  if (fresh.length) {
    const people = await db.user.findMany({ where: { isActive: true, department: { name: { in: [FINANCE_TEAM, "Leadership", SIDES.SALES.team, SIDES.DELIVERY.team] } } }, select: { id: true, department: { select: { name: true } } } });
    for (const p of people) {
      const team = p.department!.name;
      const theirs = fresh.filter((i) =>
        team === FINANCE_TEAM ? true : team === "Leadership" ? i.side === "BOTH" : i.ownerId === p.id && i.side !== "BOTH" && SIDES[i.side].team === team);
      if (!theirs.length) continue;
      sent += await notify([p.id], {
        title: `Campaign watch: ${theirs.length} new ${theirs.length === 1 ? "thing" : "things"} to check`,
        body: theirs.slice(0, 3).map((i) => `${i.title}: ${i.label}`).join("\n") + (theirs.length > 3 ? `\nand ${theirs.length - 3} more` : ""),
        href: "/affiliate/watch",
        key: `watch:${today}`,
      });
    }
  }
  const value = { date: today, keys: issues.map((i) => i.key) };
  await db.setting.upsert({ where: { key: "campaignWatch" }, update: { value }, create: { key: "campaignWatch", value } });
  return sent;
}

/** Records that were marked disputed at any point, even if settled since. */
export async function everDisputed(rows: { id: number }[]) {
  const entries = await db.auditLog.findMany({
    where: { entityType: "VALIDATION", action: "STATUS", after: { path: ["status"], equals: "DISPUTED" }, entityId: { in: rows.map((r) => String(r.id)) } },
    select: { entityId: true },
  });
  return new Set(entries.map((e) => Number(e.entityId)));
}

/** Publisher scorecard for the last `months` validation months. Callers check the person may see Delivery. */
export async function publisherScores(today: string, months: number) {
  const to = today.slice(0, 7), from = shiftMonth(to, 1 - months), previousFrom = shiftMonth(from, -months);
  const rows = await checkRows({ side: "DELIVERY", month: { gte: previousFrom, lte: to } });
  return { from, to, scores: scorecard(rows, from, previousFrom, await everDisputed(rows.filter((r) => r.month >= from))) };
}

/** Everything behind one campaign's month, with the differences already worked out, for the assistant to explain. */
export async function explainCampaign(a: AffiliateAccess, search: string, month: string) {
  const sides = (["SALES", "DELIVERY"] as const).filter((s) => canViewSide(a, s));
  const words = search.split(/\s+/).filter((w) => /\w/.test(w)).slice(0, 8);
  const campaigns = await db.campaign.findMany({
    where: { AND: words.map((w) => ({ OR: [{ name: { contains: w, mode: "insensitive" as const } }, { advertiser: { name: { contains: w, mode: "insensitive" as const } } }] })) },
    include: { advertiser: true },
    take: 6,
  });
  if (!campaigns.length) return { note: "No campaign matches those words. Try fewer: just the campaign or client name." };
  if (campaigns.length > 5) return { note: "More than 5 campaigns match. Ask which one.", examples: campaigns.map((c) => `${c.advertiser.name} · ${c.name}`) };
  const before = shiftMonth(month, -1);
  const ids = campaigns.map((c) => c.id);
  const [rows, details, pct] = await Promise.all([
    checkRows({ campaignId: { in: ids }, side: { in: sides }, month: { gte: shiftMonth(month, -LOOK_BACK), lte: month } }),
    db.validation.findMany({ where: { campaignId: { in: ids }, side: { in: sides }, month }, select: { id: true, rejectedConversions: true, deduction: true, remarks: true } }),
    changePct(),
  ]);
  const notes = await db.auditLog.findMany({ where: { entityType: "VALIDATION", action: { in: ["STATUS", "REVISION"] }, entityId: { in: details.map((d) => String(d.id)) } }, orderBy: { createdAt: "asc" }, select: { entityId: true, metadata: true } });
  const noteOf = new Map(notes.flatMap((n) => { const t = (n.metadata as { note?: string } | null)?.note; return t ? [[Number(n.entityId), t.slice(0, 500)] as const] : []; }));
  const margins = seesMargins(a);
  const recs = margins ? reconcile(rows.filter((r) => r.status !== "DRAFT")) : [];
  const cents = (n: number) => Math.round(n * 100) / 100;
  const name = new Map(campaigns.map((c) => [c.id, `${c.advertiser.name} · ${c.name}`]));
  const flat = (g: RecRow) => ({
    month: g.month, revenue_approved: g.revenue.approved, revenue_open: cents(g.revenue.pending + g.revenue.disputed), cost_approved: g.cost.approved, cost_open: cents(g.cost.pending + g.cost.disputed),
    margin: g.margin, margin_pct: g.marginPct, client_approved_conversions: g.clientConv, publisher_approved_conversions: g.publisherConv,
  });
  return {
    month,
    ...(margins
      ? {
          comparison: recs.filter((g) => g.month === month).map((g) => {
            const p = recs.find((x) => x.month === before && x.campaignId === g.campaignId && x.geo === g.geo && x.currency === g.currency);
            return {
              campaign: name.get(g.campaignId), geo: g.geo, currency: g.currency, this_month: flat(g), month_before: p ? flat(p) : null,
              publisher_minus_client_conversions: g.publisherConv - g.clientConv,
              ...(p && { change: { revenue_approved: cents(g.revenue.approved - p.revenue.approved), cost_approved: cents(g.cost.approved - p.cost.approved), margin: cents(g.margin - p.margin), client_conversions: g.clientConv - p.clientConv, publisher_conversions: g.publisherConv - p.publisherConv } }),
              link: `/affiliate/overview?month=${month}&campaign=${g.campaignId}`,
            };
          }),
        }
      : { note: `This person sees only ${sides[0]?.toLowerCase()} records, so there's no comparison between client and publisher figures or margin.` }),
    records: rows.filter((r) => r.month === month).slice(0, 60).map((r) => {
      const d = details.find((x) => x.id === r.id);
      return {
        number: r.number, side: r.side, campaign: name.get(r.campaignId), publisher: r.publisher, geo: r.geo, status: STATUS_LABEL[r.status], total_conversions: r.totalConversions,
        approved_conversions: r.approvedConversions, rejected_conversions: d?.rejectedConversions, gross_amount: r.amount, deduction: Number(d?.deduction ?? 0), counted_amount: cents(counted(r)), currency: r.currency,
        amount_per_approved_conversion: r.approvedConversions ? cents(r.amount / r.approvedConversions) : null,
        remarks: d?.remarks?.slice(0, 500) ?? null, latest_note: noteOf.get(r.id) ?? null, link: `/affiliate/${SIDES[r.side].slug}/${r.id}`,
      };
    }),
    flags: findIssues(rows, { from: month, changePct: pct }).filter((i) => canSee(a, i)).map(({ label, title, detail }) => ({ about: label, title, detail })),
  };
}
