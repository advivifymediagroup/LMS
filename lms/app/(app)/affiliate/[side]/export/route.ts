import { notFound } from "next/navigation";
import { listFilter, requireAffiliate, sheetFilter } from "@/lib/affiliate";
import { PAYMENT_LABEL, payment, SIDES, STATUS_LABEL, sideFromSlug } from "@/lib/affiliate-rules";
import { toCsv } from "@/lib/csv";
import { db } from "@/lib/db";
import { toIso } from "@/lib/leave-days";
import { SHEET_FIELDS, sheetNumber } from "@/lib/team-sheet";

const download = (csv: string, name: string) => new Response("\uFEFF" + csv, {
  headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"` },
});

/** Every field of the filtered validations (or daily sheet rows), for Excel. */
export async function GET(req: Request, { params }: RouteContext<"/affiliate/[side]/export">) {
  const side = sideFromSlug((await params).side);
  if (!side) notFound();
  await requireAffiliate(side);
  const query = Object.fromEntries(new URL(req.url).searchParams);
  if (side === "SALES" && query.view === "sheet") {
    const { month, where } = await sheetFilter(query);
    const rows = await db.salesRow.findMany({ where, include: { validation: true }, orderBy: [{ line: "asc" }, { id: "asc" }] });
    return download(toCsv([
      [...SHEET_FIELDS.map(([, label]) => label), "Validation", "Validation status"],
      ...rows.map((r) => [...SHEET_FIELDS.map(([f]) => sheetNumber(r[f]) ?? r[f]), r.validation?.number ?? "", r.validation ? STATUS_LABEL[r.validation.status] : ""]),
    ]), `sales-daily-sheet-${month}`);
  }
  const { month, where } = listFilter(side, query);
  const rows = await db.validation.findMany({
    where, include: { campaign: { include: { advertiser: true } }, publisher: true, createdBy: true }, orderBy: [{ month: "desc" }, { number: "asc" }],
  });
  const d = side === "DELIVERY";
  const day = (x: Date | null) => (x ? toIso(x) : "");
  const n = (x: { toString(): string } | null) => (x == null ? "" : Number(x));
  const csv = toCsv([
    ["ID", "Month", "Client", "Campaign", ...(d ? ["Publisher", "Publisher ID"] : ["Client campaign ID"]), "GEO", "Platform", "Offer model",
      d ? "Delivered conversions" : "Total conversions", "Approved conversions", "Rejected conversions", ...(d ? ["Payout rate", "Gross amount"] : ["Approved amount"]),
      "Deduction", "Net amount", ...(d ? [] : ["Finance approved (partial)"]), "Currency", "Status",
      ...(d ? ["Payment", "Invoice number", "Invoice date", "Sent to publisher", "Paid on", "Payment ref."] : []),
      "Revision", "Upload ID", "Uploaded by", "Created", "Remarks"],
    ...rows.map((r) => [
      r.number, r.month, r.campaign.advertiser.name, r.campaign.name, ...(d ? [r.publisher?.name ?? "", r.publisher?.code ?? ""] : [r.clientRef ?? ""]),
      r.geo, r.platform ?? "", r.offerModel, r.totalConversions, r.approvedConversions, r.rejectedConversions,
      ...(d ? [n(r.payoutRate), n(r.amount)] : [n(r.amount)]), n(r.deduction), n(r.netAmount), ...(d ? [] : [n(r.approvedAmount)]), r.currency, STATUS_LABEL[r.status],
      ...(d ? [PAYMENT_LABEL[payment(r.status)], r.invoiceNumber ?? "", day(r.invoiceDate), day(r.sentDate), day(r.paidDate), r.paymentRef ?? ""] : []),
      r.revision, r.importId ?? "", r.createdBy.name, r.createdAt.toISOString().slice(0, 10), r.remarks ?? "",
    ]),
  ]);
  return download(csv, `${SIDES[side].slug}-validations${month ? `-${month}` : ""}`);
}
