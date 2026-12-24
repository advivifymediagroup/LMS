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

/** Every column of the daily sheet: field, label, and the header names used for it over the months (best first). */
export const SHEET_FIELDS = [
  ["date", "Date", /^date$/], ["am", "AM", FIELDS.am], ["entity", "Entity", /^entity$/], ["tracker", "Tracker", /^tracker$/], ["afPrt", "AF_PRT", /^afprt$/],
  ["offerId", "Offer ID", /^of+erid$/], ["offer", "Offer name", FIELDS.offer], ["trackingTool", "Tracker (tool)", /^tracker$/], ["client", "Adv", FIELDS.client], ["publisher", "Pub", /^pub$/],
  ["trafficBy", "Traffic by", /^trafficby$/], ["sheetStatus", "Status", /^status$/], ["expectedConv", "Expected conv.", /^(expected|expe?c?te?d?conv|expectedrev)$/],
  ["approvedConv", "Approved conv.", FIELDS.approved], ["conv", "Conv.", FIELDS.conv], ["advPo", "ADV PO", FIELDS.po], ["pubPo", "PUB PO", /^pubpo$/], ["currency", "Currency", FIELDS.currency],
  ["advRevenue", "ADV revenue", /^advrevenue$/], ["pubRevenue", "Pub revenue", /^pubrevenue$/], ["profit", "Profit", /^profit$/],
  ["expectedRevenue", "Expected revenue", /^expected(r|rv)$/, /^expectedpo$/], ["approvedRevenue", "Approved revenue", /^(approvedrevenu[ew]|approvedamount|approvedadvrev|confirmadvrevenue)$/],
  ["approvedPubRevenue", "Approved pub revenue", /^approvedpubrev$/],
] as const satisfies readonly (readonly [string, string, ...RegExp[]])[];
export type SheetField = (typeof SHEET_FIELDS)[number][0];
export type SheetRow = Record<SheetField, string>;
export const SHEET_TEXT_MAX = 300;
export const SHEET_NUMBERS: readonly string[] = ["expectedConv", "approvedConv", "conv", "advPo", "pubPo", "advRevenue", "pubRevenue", "profit", "expectedRevenue", "approvedRevenue", "approvedPubRevenue"];

/** A sheet value as a number, or null for blanks and text such as "pending" or "TR 60, HU 40". */
export const sheetNumber = (s: string) => { const v = normNumber(s); return v !== "" && Number.isFinite(Number(v)) ? Number(v) : null; };
const cents = (n: number) => String(Math.round(n * 100) / 100);

/** Every row of the tab that names a client or an offer, with all its columns; `line` is its row number in Excel. */
export function allSheetRows(rows: string[][]): (SheetRow & { line: number })[] {
  const at = rows[0].map(headerKey);
  // "Tracker" appears twice, the tool second; of two "ADV Revenue" columns the last is the filled one.
  const cols = SHEET_FIELDS.map(([f, , ...res]) => [f, f === "trackingTool" || f === "advRevenue" ? at.findLastIndex((h) => res[0].test(h)) : res.map((re) => at.findIndex((h) => re.test(h))).find((i) => i >= 0) ?? -1] as const);
  return rows.slice(1).flatMap((r, i) => {
    const row = Object.fromEntries(cols.map(([f, c]) => {
      let v = (c < 0 ? "" : r[c] ?? "").replace(/\s+/g, " ").trim().slice(0, SHEET_TEXT_MAX);
      if (/^#(REF|VALUE|N\/A|DIV\/0|NAME|NUM|NULL)[!?]?$/.test(v)) v = ""; // Excel errors
      if (f === "date" && /^\d{5}(\.\d+)?$/.test(v)) v = isoFromSerial(v);
      return [f, v];
    })) as SheetRow;
    return row.client || row.offer ? [{ ...row, line: i + 2 }] : [];
  });
}

/** Works out the money columns of a row typed in the portal, the way the sheet's formulas do. */
export function withMoney(r: SheetRow): SheetRow {
  const [conv, expected, adv, pub] = [r.conv, r.expectedConv, r.advPo, r.pubPo].map(sheetNumber);
  const times = (a: number | null, b: number | null) => (a === null || b === null ? null : a * b);
  const advRev = times(conv, adv), pubRev = times(conv, pub), exp = times(expected, adv);
  const out = (n: number | null) => (n === null ? "" : cents(n));
  return { ...r, advRevenue: out(advRev), pubRevenue: out(pubRev), profit: out(advRev === null || pubRev === null ? null : advRev - pubRev), expectedRevenue: out(exp) };
}

/** The columns typed in on a Sales validation; the rest come from the record itself or are worked out. */
export const TYPED_FIELDS: readonly SheetField[] = ["date", "am", "entity", "tracker", "afPrt", "offerId", "trackingTool", "publisher", "trafficBy", "sheetStatus", "expectedConv", "advPo", "pubPo"];

/** Totals of a money column per currency, for rows where it is a number. */
export function sheetTotals(rows: SheetRow[], field: SheetField) {
  const by = new Map<string, number>();
  for (const r of rows) { const n = sheetNumber(r[field]), c = /^[A-Z]{3}$/.test(r.currency.toUpperCase()) ? r.currency.toUpperCase() : "USD"; if (n) by.set(c, (by.get(c) ?? 0) + n); }
  return [...by].map(([currency, netAmount]) => ({ currency, netAmount }));
}

/**
 * One month's tab → rows for the Sales upload, header first. Rows with no conversions are left out,
 * so before the month's first conversion there is only the header.
 */
export function fromTeamSheet(rows: string[][], month: string): { error: string } | { rows: string[][] } {
  const c = columns(rows[0]);
  const cell = (r: string[], f: string) => (c[f] < 0 ? "" : (r[c[f]] ?? "").replace(/\s+/g, " ").trim());
  const num = sheetNumber;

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
  if (!groups.size && !allSheetRows(rows).length) return { error: "This tab has no rows yet." };

  const out = [...groups.values()].map((g) => {
    const v: Record<string, string> = {
      month, client: g.client, campaign: g.offer, ...fromOfferName(g.offer), currency: g.currency, deduction: "",
      totalConversions: String(g.total), approvedConversions: String(g.approved), amount: g.amount === null ? "" : String(Math.round(g.amount * 100) / 100),
      remarks: [
        g.awaiting ? `${AWAITING} for ${g.awaiting} of ${g.total} conversions${g.notes.size ? ` (sheet says: ${[...g.notes].join(", ")})` : ""}.` : "",
        `${FROM_SHEET}, row${g.lines.length === 1 ? "" : "s"} ${g.lines.slice(0, 30).join(", ")}${g.lines.length > 30 ? "…" : ""}.`,
        g.ams.size ? `AM: ${[...g.ams].join(", ")}.` : "",
      ].filter(Boolean).join(" "),
      sheetRows: g.lines.join(" "),
    };
    return IMPORT_COLUMNS.SALES.map((col) => v[col.field] ?? "");
  });
  return { rows: [IMPORT_COLUMNS.SALES.map((col) => col.header), ...out] };
}
