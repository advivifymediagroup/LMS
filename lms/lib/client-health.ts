// Client health score: four checks per client, each 0 to 1, averaged to 0-100. Pure (tests load it directly).
// HOW_SCORED is shown on the page, so staff can see exactly what counts. Change the two together.
import type { CheckRow } from "./affiliate-checks.ts";
import { bucket, counted, reconcile, shiftMonth } from "./affiliate-rules.ts";

export const DUE_DAY = 10; // a month's client validation is due by this day of the next month
const WINDOW = 3; // months scored
export const HISTORY = 6; // months of records needed to score them
const BACKFILL_DAYS = 45; // entered later than this after the month ended = old data being loaded, not a late client
const LATE_INVOICE_DAYS = 30;
const DROP_FOR_ZERO = 50; // % fall in client revenue that takes the whole check
const MARGIN_POINTS = 10;
const WEAK = 0.4;

export const HOW_SCORED: [string, string][] = [
  ["Reporting", `Client validations for the last ${WINDOW} months. A missing month loses its full share; one entered after the ${DUE_DAY}th of the next month loses half.`],
  ["Disputes", "Share of the client's validations that were disputed at any point. A partial approval counts as half."],
  ["Payments", `Invoices on the Finance page that fell due in the last 6 months or are still unpaid. Up to ${LATE_INVOICE_DAYS} days late loses half, longer loses all. Invoices match on the client's name.`],
  ["Revenue and margin", `Latest month's revenue against the average of up to 3 months before; a ${DROP_FOR_ZERO}% fall loses everything. So does a negative margin; a margin down ${MARGIN_POINTS} points or more loses half.`],
];

export type Level = "HEALTHY" | "WATCH" | "AT_RISK" | "NO_DATA";
export const LEVEL_LABEL: Record<Level, string> = { HEALTHY: "Healthy", WATCH: "Watch", AT_RISK: "At risk", NO_DATA: "Not enough data" };
export type Factor = { name: string; score: number | null; reason: string };
export type Health = { clientId: number; client: string; level: Level; score: number | null; factors: Factor[] };
export type InvoiceRow = { client: string; status: "SENT" | "PAID"; dueDate: string; paidDate: string | null };

export const sameName = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
const monthEnd = (m: string) => `${shiftMonth(m, 1)}-01`;
const avg = (n: number[]) => n.reduce((x, y) => x + y, 0) / n.length;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const money = (n: number, c: string) => `${(Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${c}`;

/** The three validation months being scored: the last one is the latest that's already due. */
export function healthWindow(today: string) {
  const to = shiftMonth(today.slice(0, 7), Number(today.slice(8, 10)) >= DUE_DAY ? -1 : -2);
  return { from: shiftMonth(to, 1 - WINDOW), to };
}

function reporting(sales: CheckRow[], activeCampaigns: Set<number>, from: string, to: string): Factor {
  const lost: number[] = [], missing: string[] = [], late: string[] = [];
  for (const rows of Map.groupBy(sales.filter((r) => activeCampaigns.has(r.campaignId)), (r) => r.campaignId).values()) {
    const first = rows.map((r) => r.month).sort()[0];
    for (let m = from > first ? from : first; m <= to; m = shiftMonth(m, 1)) {
      const got = rows.filter((r) => r.month === m);
      // The first record entered for the month is when the client's numbers arrived.
      const after = got.length ? Math.min(...got.map((r) => daysBetween(monthEnd(m), r.createdOn) + 1)) : 0;
      const isLate = after > DUE_DAY && after <= BACKFILL_DAYS;
      lost.push(!got.length ? 1 : isLate ? 0.5 : 0);
      if (!got.length) missing.push(`${rows[0].campaign} ${m}`);
      else if (isLate) late.push(`${rows[0].campaign} ${m}`);
    }
  }
  if (!lost.length) return { name: "Reporting", score: null, reason: "No client validations in the last 6 months." };
  const list = (l: string[]) => l.slice(0, 3).join(", ") + (l.length > 3 ? ` and ${l.length - 3} more` : "");
  const reason = [missing.length && `Missing: ${list(missing)}.`, late.length && `Entered late: ${list(late)}.`].filter(Boolean).join(" ");
  return { name: "Reporting", score: 1 - avg(lost), reason: reason || "Every expected validation is in, on time." };
}

function disputes(sales: CheckRow[], everDisputed: Set<number>): Factor {
  if (!sales.length) return { name: "Disputes", score: null, reason: "No validations in these months." };
  const bad = sales.filter((r) => r.status === "DISPUTED" || everDisputed.has(r.id));
  const partial = sales.filter((r) => r.status === "PARTIALLY_APPROVED" && !bad.includes(r));
  const open = bad.filter((r) => r.status === "DISPUTED").length;
  const reason = [bad.length && `${bad.length} of ${plural(sales.length, "validation")} disputed${open ? ` (${open} still open)` : ""}.`, partial.length && `${partial.length} of ${sales.length} only partially approved.`].filter(Boolean).join(" ");
  return { name: "Disputes", score: 1 - (bad.length + partial.length / 2) / sales.length, reason: reason || `None on ${plural(sales.length, "validation")}.` };
}

// Counts and days only: people who can't open the Finance page see this too, so no amounts or invoice numbers.
function payments(invoices: InvoiceRow[], today: string): Factor {
  const since = `${shiftMonth(today.slice(0, 7), -6)}-01`;
  const due = invoices.filter((i) => i.dueDate < today && (i.status === "SENT" || i.dueDate >= since));
  if (!due.length) return { name: "Payments", score: null, reason: "No invoices due under this client's name." };
  const days = due.map((i) => Math.max(0, daysBetween(i.dueDate, i.status === "PAID" ? (i.paidDate ?? i.dueDate) : today)));
  const unpaid = due.filter((i) => i.status === "SENT").length, late = days.filter(Boolean).length;
  return {
    name: "Payments",
    score: 1 - avg(days.map((d) => (d === 0 ? 0 : d <= LATE_INVOICE_DAYS ? 0.5 : 1))),
    reason: late ? `${late} of ${plural(due.length, "invoice")} ${unpaid ? "overdue or paid late" : "paid late"}, the longest by ${plural(Math.max(...days), "day")}${unpaid ? `; ${unpaid} still unpaid` : ""}.` : `${plural(due.length, "invoice")} paid on time.`,
  };
}

function revenueAndMargin(rows: CheckRow[], from: string): Factor {
  const name = "Revenue and margin";
  const scores: number[] = [], bad: string[] = [], fine: string[] = [];
  for (const [currency, list] of Map.groupBy(rows, (r) => r.currency)) {
    // Revenue: everything submitted, so a month still in review doesn't look like a fall.
    const byMonth = new Map<string, number>();
    for (const r of list) if (r.side === "SALES") byMonth.set(r.month, (byMonth.get(r.month) ?? 0) + counted(r));
    const months = [...byMonth.keys()].sort();
    const last = months.at(-1);
    const before = last ? months.filter((m) => m < last && m >= shiftMonth(last, -3)) : [];
    if (last && last >= from && before.length) {
      const was = avg(before.map((m) => byMonth.get(m)!)), now = byMonth.get(last)!;
      const drop = was ? ((was - now) / was) * 100 : 0;
      scores.push(1 - Math.min(1, Math.max(0, drop) / DROP_FOR_ZERO));
      (drop >= 10 ? bad : fine).push(`Revenue ${money(now, currency)} in ${last}, ${drop > 0 ? "down" : "up"} ${Math.abs(Math.round(drop))}% on ${money(was, currency)} before.`);
    }
    // Margin: only months where every record on both sides is approved, so half-finished months don't distort it.
    const settled = [...Map.groupBy(list, (r) => r.month)].flatMap(([month, l]) => {
      if (l.some((r) => bucket(r.side, r.status) !== "approved")) return [];
      const rec = reconcile(l);
      const revenue = rec.reduce((n, g) => n + g.revenue.approved, 0), cost = rec.reduce((n, g) => n + g.cost.approved, 0);
      return revenue && cost ? [{ month, margin: revenue - cost, pct: Math.round(((revenue - cost) / revenue) * 1000) / 10 }] : [];
    }).sort((x, y) => x.month.localeCompare(y.month));
    const m = settled.at(-1), prev = settled.at(-2);
    if (m && m.month >= from) {
      const fell = prev ? prev.pct - m.pct : 0;
      scores.push(m.margin < 0 ? 0 : fell >= MARGIN_POINTS ? 0.5 : 1);
      if (m.margin < 0 || fell >= MARGIN_POINTS) bad.push(`Margin ${m.pct}% (${money(m.margin, currency)}) in ${m.month}${prev ? `, ${prev.pct}% in ${prev.month}` : ""}.`);
      else fine.push(`Margin ${m.pct}% in ${m.month}.`);
    }
  }
  if (!scores.length) return { name, score: null, reason: "Needs two months of revenue, or one month fully approved on both sides." };
  return { name, score: Math.min(...scores), reason: (bad.length ? bad : fine).join(" ") }; // the worst currency counts
}

export type Client = { id: number; name: string; activeCampaigns: number[] };

/** Scores each client from the last HISTORY months of records. Worst first; drafts don't count. */
export function scoreClients(clients: Client[], rows: CheckRow[], invoices: InvoiceRow[], everDisputed: Set<number>, today: string): Health[] {
  const { from, to } = healthWindow(today);
  const byClient = Map.groupBy(rows.filter((r) => r.status !== "DRAFT" && r.month <= to), (r) => r.clientId);
  const byName = Map.groupBy(invoices, (i) => sameName(i.client));
  return clients.map((c) => {
    const mine = byClient.get(c.id) ?? [];
    const sales = mine.filter((r) => r.side === "SALES");
    const factors = [
      reporting(sales, new Set(c.activeCampaigns), from, to),
      disputes(sales.filter((r) => r.month >= from), everDisputed),
      payments(byName.get(sameName(c.name)) ?? [], today),
      revenueAndMargin(mine, from),
    ];
    const known = factors.flatMap((f) => (f.score == null ? [] : [f.score]));
    if (factors[0].score == null) return { clientId: c.id, client: c.name, level: "NO_DATA" as const, score: null, factors };
    const score = Math.round(avg(known) * 100), weak = known.filter((s) => s < WEAK).length;
    // One bad check can hide behind three good ones, so it caps the level.
    const level: Level = score < 50 || weak > 1 ? "AT_RISK" : score < 75 || weak ? "WATCH" : "HEALTHY";
    return { clientId: c.id, client: c.name, level, score, factors };
  }).sort((x, y) => (x.score ?? 101) - (y.score ?? 101) || x.client.localeCompare(y.client));
}
