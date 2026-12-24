import Link from "next/link";
import { notFound } from "next/navigation";
import type { ValidationStatus as Status } from "@prisma/client";
import { db } from "@/lib/db";
import { actorFor, listFilter, requireAffiliate, sheetFilter } from "@/lib/affiliate";
import { SIDES, STATUS_LABEL, STATUSES, sideFromSlug } from "@/lib/affiliate-rules";
import { sheetTotals } from "@/lib/team-sheet";
import { StatCard } from "../../ui";
import { amount, SheetTable, totals, ValidationStatus } from "../ui";

function Views({ sheet }: { sheet?: boolean }) {
  const tab = (on: boolean) => `btn btn-sm ${on ? "btn-accent" : ""}`;
  return (
    <nav className="flex gap-2" aria-label="Sales validation views">
      <Link href="/affiliate/sales" className={tab(!sheet)} aria-current={sheet ? undefined : "page"}>Validations</Link>
      <Link href="/affiliate/sales?view=sheet" className={tab(!!sheet)} aria-current={sheet ? "page" : undefined}>Daily sheet</Link>
    </nav>
  );
}

/** The Sales team's daily sheet for one month: every row and column, each linked to its validation. */
async function DailySheet({ query, canAdd }: { query: Record<string, string | string[] | undefined>; canAdd: boolean }) {
  const { month, search, converted, where } = await sheetFilter(query);
  const rows = await db.salesRow.findMany({ where, include: { validation: { select: { id: true, number: true, status: true } } }, orderBy: [{ line: "asc" }, { id: "asc" }] });
  const live = rows.filter((r) => r.validationId).length;
  return (
    <div className="flex flex-col gap-6">
      <Views sheet />
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Rows" value={rows.length} note={`${live} with conversions, in ${month}`} />
        <StatCard label="ADV revenue" value={totals(sheetTotals(rows, "advRevenue"))} note="As in the sheet, before approval" />
        <StatCard label="Pub revenue" value={totals(sheetTotals(rows, "pubRevenue"))} note="Payable to publishers" />
        <StatCard label="Profit (ADV − pub revenue)" value={totals([...sheetTotals(rows, "advRevenue"), ...sheetTotals(rows, "pubRevenue").map((t) => ({ ...t, netAmount: -t.netAmount }))])} note={`Expected revenue ${totals(sheetTotals(rows, "expectedRevenue"))}`} />
      </div>
      <section className="flex min-w-0 flex-col gap-3">
        <form className="flex flex-wrap items-end gap-2.5">
          <input type="hidden" name="view" value="sheet" />
          <div><label className="label" htmlFor="f-month">Month</label><input className="input h-10" id="f-month" name="month" type="month" defaultValue={month} /></div>
          <div className="min-w-[200px] flex-1"><label className="label" htmlFor="f-q">Search</label><input className="input h-10 w-full max-w-[340px]" id="f-q" name="q" defaultValue={search} placeholder="AM, client, offer, publisher, traffic by, status…" /></div>
          <label className="flex h-10 items-center gap-1.5 text-sm"><input type="checkbox" name="conv" value="1" defaultChecked={converted} /> With conversions only</label>
          <button className="btn h-10">Filter</button>
          {(search || converted) && <Link href={`/affiliate/sales?view=sheet&month=${month}`} className="link h-10 content-center text-sm">Clear</Link>}
          <div className="ml-auto flex flex-wrap gap-2">
            <a href={`/affiliate/sales/export?${new URLSearchParams({ view: "sheet", month, ...(search && { q: search }), ...(converted && { conv: "1" }) })}`} className="btn h-10">Export CSV</a>
            {canAdd && <Link href="/affiliate/sales/import" className="btn btn-accent h-10">Upload daily sheet</Link>}
          </div>
        </form>
        <SheetTable rows={rows} validations empty={search || converted ? "No rows match." : `No daily sheet for ${month} yet. Upload it to see every row here.`} />
      </section>
    </div>
  );
}

export default async function ValidationsPage({ params, searchParams }: PageProps<"/affiliate/[side]">) {
  const side = sideFromSlug((await params).side);
  if (!side) notFound();
  const a = await requireAffiliate(side);
  const meta = SIDES[side];
  const query = await searchParams;
  const canAdd = actorFor(a, side).team || a.admin;
  if (side === "SALES" && query.view === "sheet") return <DailySheet query={query} canAdd={canAdd} />;
  const { month, status, search, where } = listFilter(side, query);
  const rows = await db.validation.findMany({
    where,
    include: { campaign: { include: { advertiser: true } }, publisher: true, createdBy: true },
    orderBy: [{ month: "desc" }, { id: "desc" }],
    take: 500,
  });
  const doneSet: Status[] = side === "SALES" ? ["APPROVED", "PARTIALLY_APPROVED", "CLOSED"] : ["APPROVED", "INVOICE_RECEIVED", "PAYMENT_PENDING", "PAID", "CLOSED"];
  const done = rows.filter((r) => doneSet.includes(r.status));
  const open = rows.filter((r) => r.status !== "DRAFT" && !doneSet.includes(r.status));
  const disputed = rows.filter((r) => r.status === "DISPUTED");
  const base = `/affiliate/${meta.slug}`;

  return (
    <div className="flex flex-col gap-6">
      {side === "SALES" && <Views />}
      <div className="grid gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Records" value={rows.length} note={month ? `For ${month}` : "All months"} />
        <StatCard label={side === "SALES" ? "Approved revenue" : "Approved payouts"} value={totals(done.map((r) => ({ currency: r.currency, netAmount: r.approvedAmount ?? r.netAmount })))} note={`${done.length} approved or later`} />
        <StatCard label="In progress" value={totals(open)} note={`${open.length} awaiting a next step`} />
        <StatCard label="Disputed" value={disputed.length} note="Need resolving" warn={disputed.length > 0} href={`${base}?status=DISPUTED`} />
      </div>

      <section className="flex min-w-0 flex-col gap-3">
        <form className="flex flex-wrap items-end gap-2.5">
          <div><label className="label" htmlFor="f-month">Month</label><input className="input h-10" id="f-month" name="month" type="month" defaultValue={month} /></div>
          <div>
            <label className="label" htmlFor="f-status">Status</label>
            <select className="input h-10" id="f-status" name="status" defaultValue={status}>
              <option value="">All statuses</option>
              {STATUSES[side].map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </div>
          <div className="min-w-[200px] flex-1"><label className="label" htmlFor="f-q">Search</label><input className="input h-10 w-full max-w-[300px]" id="f-q" name="q" defaultValue={search} placeholder={`ID, upload ID, client, campaign${side === "DELIVERY" ? ", publisher" : ""}`} /></div>
          <button className="btn h-10">Filter</button>
          {(month || status || search) && <Link href={base} className="link h-10 content-center text-sm">Clear</Link>}
          <div className="ml-auto flex flex-wrap gap-2">
            <a href={`${base}/export?${new URLSearchParams({ ...(month && { month }), ...(status && { status }), ...(search && { q: search }) })}`} className="btn h-10">Export CSV</a>
            {canAdd && <Link href={`${base}/import`} className="btn h-10">Bulk upload</Link>}
            {canAdd && <Link href={`${base}/new`} className="btn btn-accent h-10">+ Add new validation</Link>}
          </div>
        </form>

        <div className="overflow-x-auto rounded-[14px] border border-gray-200 bg-white">
          <table className="table min-w-[900px]">
            <thead>
              <tr>
                <th>ID</th><th>Month</th><th>Client · campaign</th>{side === "DELIVERY" && <th>Publisher</th>}<th>GEO</th>
                <th className="text-right">Approved conv.</th><th className="text-right">{side === "SALES" ? "Net revenue" : "Net payable"}</th><th>Status</th><th>Uploaded by</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="hover:bg-[#fcfbf9]">
                  <td><Link className="link font-mono text-[13px]" href={`${base}/${r.id}`}>{r.number}</Link></td>
                  <td className="font-mono text-[12.5px]">{r.month}</td>
                  <td><span className="font-semibold">{r.campaign.advertiser.name}</span><div className="truncate text-xs text-gray-500">{r.campaign.name}</div></td>
                  {side === "DELIVERY" && <td>{r.publisher?.name}</td>}
                  <td className="font-mono text-[12.5px]">{r.geo}</td>
                  <td className="text-right font-mono text-[13px]">{r.approvedConversions.toLocaleString("en-IN")}</td>
                  <td className="text-right font-mono text-[13px] font-semibold">{amount(r.netAmount, r.currency)}</td>
                  <td><ValidationStatus s={r.status} /></td>
                  <td className="text-[13px] text-gray-600">{r.createdBy.name}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={9} className="py-8 text-center text-sm text-gray-500">No {meta.label.toLowerCase()} validations{month || status || search ? " match" : " yet"}.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export async function generateMetadata({ params }: PageProps<"/affiliate/[side]">) {
  const side = sideFromSlug((await params).side);
  return { title: side ? `${SIDES[side].label} validations` : "Validations" };
}
