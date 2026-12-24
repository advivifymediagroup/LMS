import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { normMonth, readSheet } from "./affiliate-rules.ts";
import { allSheetRows, fromOfferName, fromTeamSheet, isAwaiting, isTeamSheet, sheetTotals, similar, tabMonth, withMoney } from "./team-sheet.ts";
import { openXlsx } from "./xlsx.ts";

const HEAD = ["DATE", "AM", "Adv", "Pub", "Offer Name", "expt conv", "Conv", "Approved by ADV", "ADV PO", "PUB PO", "Currency(usd)", "ADV Revenue", "approved revenue"];
const lines = (rows: string[][], month = "2026-10") => {
  const r = fromTeamSheet([HEAD, ...rows], month);
  assert.ok("rows" in r, JSON.stringify(r));
  const s = readSheet("SALES", r.rows);
  assert.ok("lines" in s);
  return s.lines.map((l) => l.values);
};

test("daily sheet: rows for one client and offer become one validation", () => {
  assert.ok(isTeamSheet([HEAD]) && !isTeamSheet([["Month", "Client", "Campaign"]]));
  const [a, b, ...rest] = lines([
    ["46296", "Raisa", "Vision seals ", "P1", "Saily", "", "100", "80", "6", "3", "USD", "600", "480"],
    ["46296", "Erica", "visionseals", "P2", "saily ", "", "10", "10", "7", "3", "USD", "70", "70"],
    ["46296", "Raisa", "Zorka", "P1", "Tangled CPI US ios", "50", "5", "", "2", "1", "", "10", ""],
    ["46296", "Raisa", "Zorka", "P1", "Never ran", "50", "", "", "2", "1", "USD", "0", ""],
  ]);
  assert.equal(rest.length, 0);
  assert.deepEqual([a.client, a.totalConversions, a.approvedConversions, a.amount, isAwaiting(a.remarks)], ["Vision seals", "110", "90", "550", false]);
  assert.deepEqual([b.currency, b.approvedConversions, b.amount, b.geo, b.platform, b.offerModel, isAwaiting(b.remarks)], ["USD", "5", "10", "US", "IOS", "CPI", true]);
});

test("daily sheet: zero approved counts as zero; odd payouts use the sheet's revenue, or stay blank", () => {
  const row = (conv: string, ok: string, po: string, rev: string) => lines([["46296", "", "Zorka", "", "X", "", conv, ok, po, "", "USD", rev, ""]])[0];
  assert.deepEqual([row("5", "0", "2", "10").amount, isAwaiting(row("5", "0", "2", "10").remarks)], ["0", false]);
  assert.equal(row("4", "2", "TR 60, HU 40", "200").amount, "100");
  assert.equal(row("4", "", "", "").amount, "");
  assert.match(row("40", "pending", "1", "40").remarks, /sheet says: pending/);
  assert.ok("error" in fromTeamSheet([HEAD, ["46296", "", "Z", "", "X", "", "1", "", "1", "", "", "1", ""]], "2027-10"));
  assert.ok("error" in fromTeamSheet([HEAD], "2026-10"));
});

test("daily sheet: every row and column is kept, whatever the month calls it", () => {
  const head = ["Date", "Created By", "Entity", "Tracker", "AF_PRT", "Offfer ID", "Name", "Tracker", "Adv", "Pub", "  Traffic By", "Status", "Expected REV", "approved conv", "Conv", "ADV PO", "PUB PO", "Currency(usd)", "Adv Revenue", "ADV Revenue", "Pub Revenue", "Expected R", "Profit", "expected po", "approved revenuw"];
  const rows = [head,
    ["46296", "Raisa", "Advivify", "MMP", "prt:x", "abc_int", "Saily", "Adjust", "Zorka", "P1", "Ragni", "Mail sent", "50", "pending", "4", "34", "15", "USD", "1", "136", "60", "1700", "76", "0", "#VALUE!"],
    ["", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "", "999"], // the sheet's own total line
    ["", "", "", "", "", "", "Never ran", "", "", "P2", "", "Not live"]];
  const [a, b, ...rest] = allSheetRows(rows);
  assert.equal(rest.length, 0);
  assert.deepEqual(a, { line: 2, date: "2026-10-01", am: "Raisa", entity: "Advivify", tracker: "MMP", afPrt: "prt:x", offerId: "abc_int", offer: "Saily", trackingTool: "Adjust", client: "Zorka", publisher: "P1", trafficBy: "Ragni", sheetStatus: "Mail sent", expectedConv: "50", approvedConv: "pending", conv: "4", advPo: "34", pubPo: "15", currency: "USD", advRevenue: "136", pubRevenue: "60", profit: "76", expectedRevenue: "1700", approvedRevenue: "", approvedPubRevenue: "" });
  assert.deepEqual([b.line, b.sheetStatus], [4, "Not live"]);
  assert.deepEqual(sheetTotals([a, b], "profit"), [{ currency: "USD", netAmount: 76 }]);
  const typed = withMoney({ ...a, conv: "10", pubPo: "TR 60, HU 40" });
  assert.deepEqual([typed.advRevenue, typed.pubRevenue, typed.profit, typed.expectedRevenue], ["340", "", "", "1700"]);
  const month = fromTeamSheet([head, rows[3]], "2026-10");
  assert.ok("rows" in month && month.rows.length === 1); // rows but no conversions yet: nothing to validate, not an error
});

test("daily sheet: tab names, offer names and misspelt clients", () => {
  assert.deepEqual(["Jan", "March", "September", "Sheet27"].map(tabMonth), [1, 3, 9, 0]);
  assert.equal(fromOfferName("BE (CTA)").geo, "");
  assert.equal(fromOfferName("Tilt Shopping (ES, IT)").geo, "");
  assert.equal(fromOfferName("Betterme_cpa_ios_us").geo, "US");
  assert.equal(fromOfferName("Helium AOS /IOS").platform, "");
  assert.ok(similar("Medixpedia", "Mediaxpedia") && similar("addomminion", "Addominion") && !similar("Advivify", "Adtriumph") && !similar("Edge", "Edgy"));
});

/** A minimal zip of deflated files (sizes and offsets are all the reader needs). */
function zip(files: Record<string, string>) {
  const local: Buffer[] = [], central: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const data = deflateRawSync(text), n = Buffer.from(name), l = Buffer.alloc(30), c = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(text.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    local.push(l, n, data); central.push(c, n); at += 30 + n.length + data.length;
  }
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(at, 16);
  return Buffer.concat([...local, ...central, e]);
}

test("xlsx: shared text, numbers, formula results, errors and gaps", () => {
  const book = openXlsx(zip({
    "xl/workbook.xml": `<workbook><sheets><sheet name="Jan &amp; co" sheetId="1" r:id="rId3"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId3" Type="x" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/sharedStrings.xml": `<sst><si><t xml:space="preserve">Adv </t></si><si><r><t>A&amp;</t></r><r><t>B</t></r></si></sst>`,
    "xl/worksheets/sheet1.xml": `<sheetData><row r="1" spans="1:4"><c r="A1" s="2" t="s"><v>0</v></c><c r="B1" s="1"/><c r="D1" t="s"><v>1</v></c></row><row r="2" s="3"/><row r="3"><c r="B3"><f>1+1</f><v>0.65000000000000002</v></c><c r="C3" t="e"><v>#REF!</v></c><c r="D3" t="str"><f>x</f><v>hi</v></c></row></sheetData>`,
  }));
  assert.deepEqual(book?.tabs, ["Jan & co"]);
  assert.deepEqual(book!.rows("Jan & co"), [["Adv ", "", "", "A&B"], [], ["", "0.65", "", "hi"]]);
  assert.equal(openXlsx(Buffer.from("not a zip")), null);
  assert.equal(normMonth("46327"), "2026-11");
});
