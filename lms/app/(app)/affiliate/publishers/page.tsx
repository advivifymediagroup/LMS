import Link from "next/link";
import { requireAffiliate } from "@/lib/affiliate";
import { todayIso } from "@/lib/leave";
import { publisherScores } from "@/lib/watch";
import { amount } from "../ui";

const PERIODS = [3, 6, 12];

export default async function PublishersPage({ searchParams }: PageProps<"/affiliate/publishers">) {
  await requireAffiliate("DELIVERY");
  const q = Number((await searchParams).months);
  const months = PERIODS.includes(q) ? q : 6;
  const { from, to, scores } = await publisherScores(await todayIso(), months);
  const pct = (n: number | null) => (n == null ? "—" : `${n}%`);
  const right = "text-right font-mono text-[13px]";
  return (
    <div className="flex flex-col gap-4">
      <nav className="flex gap-2" aria-label="Period">
        {PERIODS.map((n) => <Link key={n} href={`/affiliate/publishers?months=${n}`} aria-current={n === months ? "page" : undefined} className={`btn btn-sm ${n === months ? "btn-primary" : ""}`}>{n} months</Link>)}
      </nav>
      <p className="text-xs text-gray-500">
        {from} to {to}, lowest approval rate first. Approval rate = approved ÷ delivered conversions, on all records except drafts. Before = the {months} months before that. Money covers approved records from this period only.
      </p>
      <div className="overflow-x-auto rounded-[14px] border border-gray-200 bg-white">
        <table className="table min-w-[1000px]">
          <thead>
            <tr>
              <th>Publisher</th><th className="text-right">Records</th><th className="text-right">Delivered</th><th className="text-right">Approved</th>
              <th className="text-right">Approval rate</th><th className="text-right">Before</th><th className="text-right">Disputed</th><th className="text-right">Revised</th>
              <th className="text-right">Approved cost</th><th className="text-right">Cost per approved</th><th className="text-right">Due</th>
            </tr>
          </thead>
          <tbody>
            {scores.map((s) => {
              const money = (f: (m: (typeof s.money)[number]) => number | null) => s.money.map((m) => <div key={m.currency}>{f(m) ? amount(f(m)!, m.currency) : "—"}</div>);
              return (
                <tr key={s.publisherId} className="align-top">
                  <td className="font-semibold"><Link className="link" href={`/affiliate/delivery?q=${encodeURIComponent(s.name)}`}>{s.name}</Link></td>
                  <td className={right}>{s.records}</td>
                  <td className={right}>{s.delivered.toLocaleString("en-IN")}</td>
                  <td className={right}>{s.approved.toLocaleString("en-IN")}</td>
                  <td className={`${right} font-semibold`}>{pct(s.approvalPct)}</td>
                  <td className={`${right} text-gray-600`}>{pct(s.previousApprovalPct)}</td>
                  <td className={`${right} ${s.disputedRecords ? "font-semibold text-red-700" : ""}`}>{s.disputedRecords || "—"}</td>
                  <td className={right}>{s.revisedRecords || "—"}</td>
                  <td className={right}>{money((m) => m.approvedCost)}</td>
                  <td className={right}>{money((m) => m.costPerApproved)}</td>
                  <td className={right}>{money((m) => m.due)}</td>
                </tr>
              );
            })}
            {!scores.length && <tr><td colSpan={11} className="py-8 text-center text-sm text-gray-500">No publisher validations in this period.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export const metadata = { title: "Publisher scorecard" };
