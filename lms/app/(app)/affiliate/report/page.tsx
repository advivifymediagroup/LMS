import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAffiliate } from "@/lib/affiliate";
import { LEVEL_LABEL } from "@/lib/client-health";
import { monthlyReport, reportMonth, weakest } from "@/lib/clients";
import { todayIso } from "@/lib/leave";
import { issueHref, seesMargins } from "@/lib/watch";
import { PrintButton } from "../../reports/print-button";
import { StatCard } from "../../ui";
import { amount } from "../ui";

const change = (n: number | null, before: string) => (n == null ? `Nothing to compare in ${before}` : `${n > 0 ? "+" : ""}${n}% on ${before}`);

export default async function MonthlyReportPage({ searchParams }: PageProps<"/affiliate/report">) {
  const a = await requireAffiliate();
  if (!seesMargins(a)) redirect("/dashboard");
  const q = (await searchParams).month, today = await todayIso();
  const month = typeof q === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(q) ? q : reportMonth(today);
  const r = await monthlyReport(today, month);
  const right = "text-right font-mono text-[13px]";
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <form className="flex flex-wrap items-end gap-2.5 print:hidden">
        <div><label className="label" htmlFor="month">Validation month</label><input className="input h-10" id="month" name="month" type="month" defaultValue={month} max={today.slice(0, 7)} /></div>
        <button className="btn h-10">Show</button>
        <span className="ml-auto flex items-center gap-3">
          <Link className="btn btn-sm" href={`/ai?q=${encodeURIComponent(`Write a short management summary of the monthly report for ${month}`)}`}>Write a summary</Link>
          <PrintButton />
        </span>
      </form>
      <div>
        <div className="eyebrow">Advivify Media Group · Internal</div>
        <h1 className="h1">Monthly report, {month}</h1>
        <p className="text-sm text-gray-600">
          {r.records.total} validations: {r.records.approved} approved, {r.records.waiting} waiting, {r.records.disputed} disputed. Revenue, cost and margin count approved records only, as they stand on {today}. A dash for margin % means no publisher cost is approved yet.
        </p>
      </div>

      {r.totals.map((t) => (
        <section key={t.currency} className="grid gap-3.5 sm:grid-cols-3">
          <StatCard label={`Client revenue (${t.currency})`} value={<span className="text-[22px]">{amount(t.revenue, t.currency)}</span>} note={change(t.revenueChangePct, r.before)} />
          <StatCard label={`Publisher cost (${t.currency})`} value={<span className="text-[22px]">{amount(t.cost, t.currency)}</span>} note={change(t.costChangePct, r.before)} />
          <StatCard label={`Gross margin (${t.currency})`} value={<span className="text-[22px]">{amount(t.margin, t.currency)}</span>} note={`${t.marginPct == null ? "No publisher cost approved yet" : `${t.marginPct}%`}${t.before?.marginPct != null ? `, was ${t.before.marginPct}%` : ""}`} warn={t.margin < 0} />
        </section>
      ))}
      {!r.records.total && <p className="card text-sm text-gray-600">No validations for {month}.</p>}

      {r.byClient.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="card-title">Clients</h2>
          <div className="overflow-x-auto rounded-[14px] border border-gray-200 bg-white">
            <table className="table">
              <thead><tr><th>Client</th><th className="text-right">Revenue</th><th className="text-right">Publisher cost</th><th className="text-right">Margin</th><th className="text-right">%</th><th className="text-right">Revenue still open</th></tr></thead>
              <tbody>
                {r.byClient.map((c) => (
                  <tr key={`${c.name}|${c.currency}`}>
                    <td className="font-semibold">{c.name}</td>
                    <td className={right}>{amount(c.revenue, c.currency)}</td>
                    <td className={right}>{amount(c.cost, c.currency)}</td>
                    <td className={`${right} font-semibold ${c.margin < 0 ? "text-red-700" : ""}`}>{amount(c.margin, c.currency)}</td>
                    <td className={right}>{c.marginPct == null ? "—" : `${c.marginPct}%`}</td>
                    <td className={right}>{c.revenueOpen ? amount(c.revenueOpen, c.currency) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {r.publishers.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="card-title">Publishers</h2>
          <div className="overflow-x-auto rounded-[14px] border border-gray-200 bg-white">
            <table className="table">
              <thead><tr><th>Publisher</th><th className="text-right">Delivered</th><th className="text-right">Approved</th><th className="text-right">Approval rate</th><th className="text-right">{r.before}</th><th className="text-right">Approved cost</th></tr></thead>
              <tbody>
                {r.publishers.map((p) => (
                  <tr key={p.publisherId}>
                    <td className="font-semibold">{p.name}</td>
                    <td className={right}>{p.delivered.toLocaleString("en-IN")}</td>
                    <td className={right}>{p.approved.toLocaleString("en-IN")}</td>
                    <td className={right}>{p.approvalPct == null ? "—" : `${p.approvalPct}%`}</td>
                    <td className={right}>{p.previousApprovalPct == null ? "—" : `${p.previousApprovalPct}%`}</td>
                    <td className={right}>{p.money.map((m) => <div key={m.currency}>{amount(m.approvedCost, m.currency)}</div>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <div className="grid items-start gap-6 md:grid-cols-2">
        <section className="card space-y-2">
          <h2 className="card-title">To look at from {month}</h2>
          <ul className="space-y-1.5 text-sm">
            {r.flags.map((i) => <li key={i.key}><span className="font-semibold">{i.title}:</span> <Link className="link" href={issueHref(i)}>{i.label}</Link>. {i.detail}</li>)}
            {!r.flags.length && <li className="text-gray-600">Nothing flagged as important.</li>}
          </ul>
        </section>
        <section className="card space-y-2">
          <h2 className="card-title">Today ({today})</h2>
          <p className="text-sm">Owed to publishers, all months: <span className="font-mono">{r.dueToPublishersNow.map((d) => amount(d.amount, d.currency)).join(" + ") || "nothing"}</span></p>
          <ul className="space-y-1.5 text-sm">
            {r.needAttentionNow.map((c) => <li key={c.clientId}><span className="font-semibold">{c.client}:</span> {LEVEL_LABEL[c.level]}, {c.score}/100. {weakest(c).reason}</li>)}
            {!r.needAttentionNow.length && <li className="text-gray-600">No client is at risk or on watch.</li>}
          </ul>
          <Link className="link text-sm print:hidden" href="/affiliate/clients">Client health</Link>
        </section>
      </div>
    </div>
  );
}

export const metadata = { title: "Monthly report" };
