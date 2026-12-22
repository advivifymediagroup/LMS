// Client health, the monthly management report and the client review pack: loads the records and works out the figures.
// Health and the report hold margins, so callers check seesMargins first. The review pack is Sales records only.
import { type CheckRow, findIssues, scorecard } from "./affiliate-checks";
import { bucket, counted, payment, reconcile, rollup, SIDES, shiftMonth } from "./affiliate-rules";
import { HISTORY, healthWindow, type Health, type Level, LEVEL_LABEL, scoreClients } from "./client-health";
import { contactGaps } from "./contact-rules";
import { db } from "./db";
import { growthIdeas } from "./growth";
import { FINANCE_TEAM } from "./finance";
import { companyHour, getSetting } from "./leave";
import { toIso } from "./leave-days";
import { notify } from "./notifications";
import { changePct, checkRows, everDisputed } from "./watch";

export async function clientHealth(today: string) {
  const { from, to } = healthWindow(today);
  const [advertisers, rows, invoices] = await Promise.all([
    db.advertiser.findMany({ where: { active: true }, include: { campaigns: { where: { active: true }, select: { id: true } } } }),
    checkRows({ month: { gte: shiftMonth(to, 1 - HISTORY), lte: to } }),
    db.invoice.findMany({ where: { status: { in: ["SENT", "PAID"] } }, select: { client: true, status: true, dueDate: true, paidDate: true } }),
  ]);
  const clients = advertisers.map((a) => ({ id: a.id, name: a.name, activeCampaigns: a.campaigns.map((c) => c.id) }));
  const due = invoices.map((i) => ({ client: i.client, status: i.status as "SENT" | "PAID", dueDate: toIso(i.dueDate), paidDate: i.paidDate ? toIso(i.paidDate) : null }));
  return { from, to, clients: scoreClients(clients, rows, due, await everDisputed(rows.filter((r) => r.side === "SALES")), today) };
}

const managers = async () =>
  (await db.user.findMany({ where: { isActive: true, department: { name: { in: [FINANCE_TEAM, "Leadership"] } } }, select: { id: true } })).map((u) => u.id);

const RANK: Record<Level, number> = { NO_DATA: 0, HEALTHY: 0, WATCH: 1, AT_RISK: 2 };
export const weakest = (h: Health) => [...h.factors].filter((f) => f.score != null).sort((x, y) => x.score! - y.score!)[0];

/** Once a day from 9:00: tells Finance and Leadership which clients dropped to a worse level since the last run. */
export async function runClientHealth(today: string, force = false) {
  const last = await getSetting<{ date: string; levels: Record<string, Level> } | null>("clientHealth", null);
  if (!force && (last?.date === today || (await companyHour()) < 9)) return 0;
  const { clients } = await clientHealth(today);
  const worse = clients.filter((c) => RANK[c.level] > RANK[last?.levels[c.clientId] ?? "NO_DATA"]);
  const sent = worse.length
    ? await notify(await managers(), {
        title: `Client health: ${worse.length} ${worse.length === 1 ? "client needs" : "clients need"} attention`,
        body: worse.slice(0, 3).map((c) => `${c.client}: ${LEVEL_LABEL[c.level]} (${c.score}/100). ${weakest(c).name}: ${weakest(c).reason}`).join("\n") + (worse.length > 3 ? `\nand ${worse.length - 3} more` : ""),
        href: "/affiliate/clients",
        key: `health:${today}`,
      })
    : 0;
  const value = { date: today, levels: Object.fromEntries(clients.map((c) => [c.clientId, c.level])) };
  await db.setting.upsert({ where: { key: "clientHealth" }, update: { value }, create: { key: "clientHealth", value } });
  return sent;
}

// ---------- Monthly report ----------

/** The month a report written today covers: validations for a month come in during the next one, so on 1 January that's November. */
export const reportMonth = (today: string) => shiftMonth(today.slice(0, 7), -2);

/** Tells Finance and Leadership on the 1st (or up to the 5th, if the server was down) that the report is ready. */
export async function runMonthlyReport(today: string, force = false) {
  if (!force && (Number(today.slice(8)) > 5 || (await companyHour()) < 9)) return 0;
  const month = reportMonth(today);
  if (!(await db.validation.count({ where: { month, status: { not: "DRAFT" } } }))) return 0;
  return notify(await managers(), { title: `Monthly report for ${month} is ready`, body: "Revenue, margin, clients, publishers and what needs attention.", href: `/affiliate/report?month=${month}`, key: `report:${month}` });
}

const cents = (n: number) => Math.round(n * 100) / 100;
const pctChange = (now: number, was: number) => (was ? Math.round(((now - was) / was) * 1000) / 10 : null);

export async function monthlyReport(today: string, month: string) {
  const before = shiftMonth(month, -1);
  const [all, health, pct, owed] = await Promise.all([
    checkRows({ month: { gte: shiftMonth(month, -3), lte: month } }),
    clientHealth(today),
    changePct(),
    db.validation.findMany({ where: { side: "DELIVERY", status: { in: ["APPROVED", "INVOICE_RECEIVED", "PAYMENT_PENDING"] } }, select: { netAmount: true, approvedAmount: true, currency: true, status: true } }),
  ]);
  const rows = all.filter((r) => r.status !== "DRAFT");
  const rec = reconcile(rows);
  const nameOf = new Map(rows.map((r) => [r.campaignId, r.client]));
  const now = rec.filter((g) => g.month === month), was = rec.filter((g) => g.month === before);
  // No approved cost yet means the margin % isn't known, not that it's 100%.
  const line = (r: ReturnType<typeof rollup>[number]) => ({ name: r.label, currency: r.currency, revenue: cents(r.revenue), cost: cents(r.cost), margin: cents(r.margin), marginPct: r.pct == null || !r.cost ? null : Math.round(r.pct * 10) / 10, revenueOpen: cents(r.open) });
  const previous = rollup(was, () => "All");
  const due = new Map<string, number>();
  for (const v of owed) {
    if (payment(v.status) !== "due") continue;
    due.set(v.currency, (due.get(v.currency) ?? 0) + counted({ side: "DELIVERY", status: v.status, netAmount: Number(v.netAmount), approvedAmount: v.approvedAmount == null ? null : Number(v.approvedAmount) }));
  }
  const current = rows.filter((r) => r.month === month);
  const count = (keep: (r: CheckRow) => boolean) => current.filter(keep).length;
  return {
    month, before,
    totals: rollup(now, () => "All").map((r) => {
      const p = previous.find((x) => x.currency === r.currency);
      return { ...line(r), before: p ? line(p) : null, revenueChangePct: p ? pctChange(r.revenue, p.revenue) : null, costChangePct: p ? pctChange(r.cost, p.cost) : null };
    }),
    records: { total: current.length, approved: count((r) => bucket(r.side, r.status) === "approved"), waiting: count((r) => bucket(r.side, r.status) === "pending"), disputed: count((r) => r.status === "DISPUTED") },
    byClient: rollup(now, (g) => nameOf.get(g.campaignId) ?? "?").map(line).sort((x, y) => x.currency.localeCompare(y.currency) || y.revenue - x.revenue),
    publishers: scorecard(rows, month, before, await everDisputed(current)),
    flags: findIssues(rows, { from: month, changePct: pct }).filter((i) => i.high),
    dueToPublishersNow: [...due].map(([currency, amount]) => ({ currency, amount: cents(amount) })),
    needAttentionNow: health.clients.filter((c) => c.level === "AT_RISK" || c.level === "WATCH"),
  };
}

// ---------- Client review pack ----------

/** What a client may see about their own campaigns: their validations only. No costs, margins, publishers, remarks or health score. */
export async function clientReview(clientId: number, today: string, months: number) {
  const client = await db.advertiser.findUnique({ where: { id: clientId } });
  if (!client) return null;
  const to = shiftMonth(today.slice(0, 7), -1), from = shiftMonth(to, 1 - months);
  const rows = (await checkRows({ side: "SALES", status: { not: "DRAFT" }, month: { gte: from, lte: to }, campaign: { advertiserId: clientId } }));
  const group = (key: (r: CheckRow) => string) =>
    [...Map.groupBy(rows, (r) => `${key(r)}|${r.currency}`).values()].map((l) => {
      const sum = (f: (r: CheckRow) => number, keep: (r: CheckRow) => boolean = () => true) => cents(l.filter(keep).reduce((n, r) => n + f(r), 0));
      const ok = (r: CheckRow) => bucket(r.side, r.status) === "approved";
      const submitted = sum((r) => r.totalConversions), approved = sum((r) => r.approvedConversions);
      return { name: key(l[0]), currency: l[0].currency, submitted, approved, approvalPct: submitted ? Math.round((approved / submitted) * 1000) / 10 : null, amountApproved: sum(counted, ok), amountOpen: sum(counted, (r) => !ok(r)) };
    });
  return {
    client: client.name, from, to,
    months: group((r) => r.month).sort((x, y) => x.name.localeCompare(y.name) || x.currency.localeCompare(y.currency)),
    campaigns: group((r) => r.campaign).sort((x, y) => x.name.localeCompare(y.name) || x.currency.localeCompare(y.currency)),
    open: rows.filter((r) => bucket(r.side, r.status) !== "approved").map((r) => ({ number: r.number, campaign: r.campaign, month: r.month, status: r.status === "DISPUTED" ? "Disputed" : "Awaiting confirmation", amount: cents(counted(r)), currency: r.currency, link: `/affiliate/${SIDES.SALES.slug}/${r.id}` })),
  };
}

// ---------- Growth ideas and contacts ----------

/** Ideas for active clients. `withHealth` adds the client's health level: only for people who see margins. */
export async function growth(today: string, withHealth: boolean) {
  const { to } = healthWindow(today);
  const [rows, active, health] = await Promise.all([
    checkRows({ side: "SALES", month: { gte: shiftMonth(to, 1 - HISTORY), lte: to } }),
    db.advertiser.findMany({ where: { active: true }, select: { id: true } }),
    withHealth ? clientHealth(today) : null,
  ]);
  const ids = new Set(active.map((c) => c.id)), level = new Map(health?.clients.map((c) => [c.clientId, c.level]));
  return growthIdeas(rows, today).filter((i) => ids.has(i.clientId)).map((i) => ({ ...i, health: level.get(i.clientId) ?? null }));
}

export async function clientContacts(clientId: number, today: string) {
  const c = await db.advertiser.findUnique({ where: { id: clientId }, include: { contacts: { orderBy: { name: "asc" } } } });
  if (!c) return null;
  return { client: c.name, contacts: c.contacts, gaps: contactGaps(c.contacts.map((x) => ({ role: x.role, lastContact: x.lastContact ? toIso(x.lastContact) : null })), today) };
}
