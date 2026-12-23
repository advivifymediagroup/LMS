// Growth ideas: where our own Sales records suggest a client could do more. Pure (tests load it directly).
// HOW_FOUND is shown on the page. Change the two together. Uses Sales records only, so Sales may see all of it.
import type { CheckRow } from "./affiliate-checks.ts";
import { shiftMonth } from "./affiliate-rules.ts";
import { healthWindow } from "./client-health.ts";

const GOOD_APPROVAL = 85; // %
const GROWTH = 20; // % more approved conversions than the month before
const MIN_CONVERSIONS = 100; // smaller numbers prove little
const QUIET_MONTHS = 2;
const MAX_GEOS = 2; // per client

export const HOW_FOUND: [string, string][] = [
  ["Ask for more volume", `Approved conversions grew ${GROWTH}% or more in the latest month, with at least ${GOOD_APPROVAL}% approved.`],
  ["Restart a campaign", `It ran in the last 6 months with at least ${GOOD_APPROVAL}% approved, but has no validation for the latest ${QUIET_MONTHS} months.`],
  ["Try a new GEO", `The client does well on an offer model that also does well for another client in a GEO this client hasn't run in the last 6 months.`],
];

export type Idea = { clientId: number; client: string; kind: string; about: string; why: string };

const pct = (rows: CheckRow[]) => {
  const total = rows.reduce((n, r) => n + r.totalConversions, 0);
  return total ? Math.round((rows.reduce((n, r) => n + r.approvedConversions, 0) / total) * 1000) / 10 : 0;
};
const approved = (rows: CheckRow[]) => rows.reduce((n, r) => n + r.approvedConversions, 0);
const good = (rows: CheckRow[]) => approved(rows) >= MIN_CONVERSIONS && pct(rows) >= GOOD_APPROVAL;
const num = (n: number) => n.toLocaleString("en-US");

/** `rows`: the last 6 due months. Clients with an open dispute are left out: settle that first. */
export function growthIdeas(all: CheckRow[], today: string): Idea[] {
  const { from, to } = healthWindow(today);
  const rows = all.filter((r) => r.side === "SALES" && r.status !== "DRAFT" && r.month <= to);
  const disputed = new Set(rows.filter((r) => r.status === "DISPUTED").map((r) => r.clientId));
  const recent = rows.filter((r) => r.month >= from);
  const markets = [...Map.groupBy(recent.filter((r) => r.geo !== "NOT SET"), (r) => `${r.clientId}|${r.offerModel}|${r.geo}`).values()].filter(good);
  const ideas: Idea[] = [];
  for (const mine of Map.groupBy(rows.filter((r) => !disputed.has(r.clientId)), (r) => r.clientId).values()) {
    const { clientId, client } = mine[0];
    const add = (kind: string, about: string, why: string) => ideas.push({ clientId, client, kind, about, why });

    // Currency, GEO and offer model are kept apart so a new one doesn't look like growth.
    for (const l of Map.groupBy(mine, (r) => `${r.campaignId}|${r.currency}|${r.geo}|${r.offerModel}`).values()) {
      const now = l.filter((r) => r.month === to), before = l.filter((r) => r.month === shiftMonth(to, -1));
      const up = approved(before) ? Math.round((approved(now) / approved(before) - 1) * 100) : 0;
      if (good(now) && approved(before) >= MIN_CONVERSIONS && up >= GROWTH)
        add(HOW_FOUND[0][0], `${l[0].campaign} (${l[0].geo})`, `Approved conversions went from ${num(approved(before))} in ${before[0].month} to ${num(approved(now))} in ${to}, up ${up}%, with ${pct(now)}% approved.`);
    }
    for (const l of Map.groupBy(mine, (r) => r.campaignId).values()) {
      const last = l.map((r) => r.month).sort().at(-1)!;
      if (last <= shiftMonth(to, -QUIET_MONTHS) && good(l))
        add(HOW_FOUND[1][0], l[0].campaign, `Last validation was for ${last}. It had ${num(approved(l))} approved conversions, ${pct(l)}% of those submitted.`);
    }
    const models = new Set(markets.filter((m) => m[0].clientId === clientId).map((m) => m[0].offerModel));
    const seen = new Set(mine.map((r) => r.geo));
    const elsewhere = markets.filter((m) => m[0].clientId !== clientId && models.has(m[0].offerModel) && !seen.has(m[0].geo));
    [...Map.groupBy(elsewhere, (m) => `${m[0].offerModel}|${m[0].geo}`).values()]
      .map((m) => m.flat()).sort((a, b) => approved(b) - approved(a)).slice(0, MAX_GEOS)
      .forEach((l) => {
        const others = new Set(l.map((r) => r.clientId)).size;
        add(HOW_FOUND[2][0], `${l[0].offerModel} in ${l[0].geo}`, `${others === 1 ? "Another client" : `${others} other clients`} had ${num(approved(l))} approved conversions there from ${from} to ${to}, ${pct(l)}% of those submitted.`);
      });
  }
  return ideas.sort((a, b) => a.client.localeCompare(b.client));
}
