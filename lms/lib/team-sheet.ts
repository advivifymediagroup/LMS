// The Sales team's own daily sheet ("Advivify daily sheet (CPI_ CPA)"): one tab per month, one row per
// client, offer and publisher. Turned into the rows of the Sales upload template, one per client and offer.
import { headerKey, IMPORT_COLUMNS, isoFromSerial, MONTHS, normNumber } from "./affiliate-rules.ts";

const FIELDS: Record<string, RegExp> = {
  date: /^date$/, am: /^(am|createdby)$/, client: /^adv$/, offer: /^(offer)?name$/, conv: /^conv(ersions?)?$/,
  approved: /^approv(ed|al)(conv(ersions?)?|co|no|byadv)?$/, po: /^advpo$/, currency: /^currency$/,
};
const columns = (head: string[]) => {
  const at = head.map(headerKey);
  return { ...Object.fromEntries(Object.entries(FIELDS).map(([f, re]) => [f, at.findIndex((h) => re.test(h))])), revenue: at.lastIndexOf("advrevenue") } as Record<string, number>;
};

export const isTeamSheet = (rows: string[][]) => {
  const c = columns(rows[0] ?? []);
  return [c.client, c.offer, c.conv, c.po].every((i) => i >= 0);
};
export const tabMonth = (tab: string) => MONTHS.findIndex((m) => tab.trim().toLowerCase().startsWith(m)) + 1; // 0 = not a month

/** Names compared without case, spaces, dots, dashes or underscores: "Vision seals" = "visionseals". */
export const nameKey = (s: string) => s.toLowerCase().replace(/[\s\-_.]+/g, "");

/** True for likely misspellings: names within two typing mistakes of each other. */
export function similar(a: string, b: string) {
  [a, b] = [nameKey(a), nameKey(b)];
  if (Math.min(a.length, b.length) < 6 || Math.abs(a.length - b.length) > 2) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) row = row.reduce<number[]>((out, _, j) => [...out, j === 0 ? i : Math.min(row[j] + 1, out[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))], []);
  return row[b.length] <= 2;
}

// ponytail: only the markets seen in the sheet; other codes stay blank and are typed in by hand.
const GEOS = new Set("US UK IN JP MX RU BR ES IT UA PH MY SG VN TH ID HK PL PK UZ DE FR CA AE CZ HU TR AU CH NG AR CO".split(" "));
/** GEO, platform and offer model when the offer name says exactly one: "Tangled CPI US ios" → US, IOS, CPI. */
export function fromOfferName(name: string) {
  const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const only = (found: string[]) => (new Set(found).size === 1 ? found[0] : "");
  return {
    // Not the first word ("BE (CTA)"), and lower case only at the end, so "in" and "it" aren't countries.
    geo: only(words.slice(1).filter((w, i, a) => w === w.toUpperCase() || i === a.length - 1).map((w) => w.toUpperCase().replace(/^TUR$/, "TR")).filter((w) => GEOS.has(w))),
    platform: only(words.map((w) => w.toUpperCase()).flatMap((w) => (w === "AOS" || w === "ANDROID" ? ["ANDROID"] : w === "IOS" ? ["IOS"] : []))),
    offerModel: only(words.map((w) => w.toUpperCase()).filter((w) => ["CPI", "CPA", "CPS", "CPL", "CPR"].includes(w))),
  };
}

export const FROM_SHEET = "From the daily sheet";
export const AWAITING = "Awaiting client approval";
export const isAwaiting = (remarks: string | null | undefined) => (remarks ?? "").startsWith(AWAITING);

/** One month's tab → rows for the Sales upload, header first. Rows with no conversions are left out. */
export function fromTeamSheet(rows: string[][], month: string): { error: string } | { rows: string[][] } {
  const c = columns(rows[0]);
  const cell = (r: string[], f: string) => (c[f] < 0 ? "" : (r[c[f]] ?? "").replace(/\s+/g, " ").trim());
  const num = (s: string) => { const v = normNumber(s); return v !== "" && Number.isFinite(Number(v)) ? Number(v) : null; };

  // The tab names carry no year, so check it against the dates.
  const years = rows.slice(1).map((r) => (/^\d{5}$/.test(cell(r, "date")) ? isoFromSerial(cell(r, "date")) : cell(r, "date")).match(/20\d\d/)?.[0]).filter((y) => y !== undefined);
  if (years.length && !years.includes(month.slice(0, 4))) return { error: `The dates in this tab are from ${years[0]}, not ${month.slice(0, 4)}. Pick the right month.` };

  type Group = { client: string; offer: string; currency: string; total: number; approved: number; amount: number | null; awaiting: number; notes: Set<string>; ams: Set<string>; lines: number[] };
  const groups = new Map<string, Group>();
  rows.slice(1).forEach((r, i) => {
    const conv = num(cell(r, "conv")) ?? 0, said = cell(r, "approved"), ok = num(said);
    if (conv <= 0 && !(ok && ok > 0)) return;
    const client = cell(r, "client"), offer = cell(r, "offer"), currency = cell(r, "currency").toUpperCase() || "USD";
    const id = [nameKey(client), nameKey(offer), currency].join("|");
    const g = groups.get(id) ?? { client, offer, currency, total: 0, approved: 0, amount: 0, awaiting: 0, notes: new Set(), ams: new Set(), lines: [] };
    groups.set(id, g);
    // A payout like "TR - 60$, HU - 40$" can't be multiplied: use the sheet's own revenue instead.
    const revenue = num(cell(r, "revenue")), po = num(cell(r, "po")) ?? (conv > 0 && revenue ? revenue / conv : null);
    const approved = ok ?? conv;
    g.total += conv;
    g.approved += approved;
    g.amount = g.amount === null || po === null ? null : g.amount + approved * po;
    if (ok === null) { g.awaiting += conv; if (said) g.notes.add(said); }
    if (cell(r, "am")) g.ams.add(cell(r, "am"));
    g.lines.push(i + 2);
  });
  if (!groups.size) return { error: "This tab has no rows with conversions yet." };

  const out = [...groups.values()].map((g) => {
    const v: Record<string, string> = {
      month, client: g.client, campaign: g.offer, ...fromOfferName(g.offer), currency: g.currency, deduction: "",
      totalConversions: String(g.total), approvedConversions: String(g.approved), amount: g.amount === null ? "" : String(Math.round(g.amount * 100) / 100),
      remarks: [
        g.awaiting ? `${AWAITING} for ${g.awaiting} of ${g.total} conversions${g.notes.size ? ` (sheet says: ${[...g.notes].join(", ")})` : ""}.` : "",
        `${FROM_SHEET}, row${g.lines.length === 1 ? "" : "s"} ${g.lines.slice(0, 30).join(", ")}${g.lines.length > 30 ? "…" : ""}.`,
        g.ams.size ? `AM: ${[...g.ams].join(", ")}.` : "",
      ].filter(Boolean).join(" "),
    };
    return IMPORT_COLUMNS.SALES.map((col) => v[col.field] ?? "");
  });
  return { rows: [IMPORT_COLUMNS.SALES.map((col) => col.header), ...out] };
}
