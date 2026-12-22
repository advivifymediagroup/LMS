import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAffiliate } from "@/lib/affiliate";
import { clientReview } from "@/lib/clients";
import { todayIso } from "@/lib/leave";
import { PrintButton } from "../../../reports/print-button";
import { amount } from "../../ui";

const PERIODS = [1, 3, 6, 12];
type Pack = NonNullable<Awaited<ReturnType<typeof clientReview>>>;

export default async function ClientReviewPage({ params, searchParams }: PageProps<"/affiliate/clients/[id]">) {
  await requireAffiliate("SALES");
  const id = Number((await params).id), q = Number((await searchParams).months);
  const months = PERIODS.includes(q) ? q : 3;
  const pack = Number.isInteger(id) && id > 0 && id < 2 ** 31 ? await clientReview(id, await todayIso(), months) : null;
  if (!pack) notFound();
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        {PERIODS.map((n) => <Link key={n} href={`/affiliate/clients/${id}?months=${n}`} aria-current={n === months ? "page" : undefined} className={`btn btn-sm ${n === months ? "btn-primary" : ""}`}>{n === 1 ? "1 month" : `${n} months`}</Link>)}
        <span className="ml-auto"><PrintButton /></span>
        <p className="basis-full text-xs text-gray-500">Safe to share with the client: it has no costs, margins, publishers, remarks or health score. Check the figures before you send it.</p>
      </div>
      <div>
        <div className="eyebrow">Advivify Media Group · Campaign review</div>
        <h1 className="h1">{pack.client}</h1>
        <p className="text-sm text-gray-600">{pack.from === pack.to ? pack.to : `${pack.from} to ${pack.to}`}</p>
      </div>
      <Figures title="By month" first="Month" rows={pack.months} />
      <Figures title="By campaign" first="Campaign" rows={pack.campaigns} />
      <section className="flex flex-col gap-3">
        <h2 className="card-title">Still open</h2>
        {pack.open.length ? (
          <ul className="space-y-1 text-sm">
            {pack.open.map((o) => <li key={o.number}><Link className="link font-mono text-[13px]" href={o.link}>{o.number}</Link> · {o.campaign} · {o.month} · {amount(o.amount, o.currency)} · {o.status}</li>)}
          </ul>
        ) : <p className="text-sm text-gray-600">Nothing. Every validation in this period is confirmed.</p>}
      </section>
    </div>
  );
}

function Figures({ title, first, rows }: { title: string; first: string; rows: Pack["months"] }) {
  const right = "text-right font-mono text-[13px]";
  return (
    <section className="flex flex-col gap-3">
      <h2 className="card-title">{title}</h2>
      <div className="overflow-x-auto rounded-[14px] border border-gray-200 bg-white">
        <table className="table">
          <thead><tr><th>{first}</th><th className="text-right">Submitted</th><th className="text-right">Approved</th><th className="text-right">Approval rate</th><th className="text-right">Confirmed amount</th><th className="text-right">Still open</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.name}|${r.currency}`}>
                <td>{r.name}</td>
                <td className={right}>{r.submitted.toLocaleString("en-IN")}</td>
                <td className={right}>{r.approved.toLocaleString("en-IN")}</td>
                <td className={right}>{r.approvalPct == null ? "—" : `${r.approvalPct}%`}</td>
                <td className={right}>{amount(r.amountApproved, r.currency)}</td>
                <td className={right}>{r.amountOpen ? amount(r.amountOpen, r.currency) : "—"}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={6} className="py-6 text-center text-sm text-gray-500">No validations in this period.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export const metadata = { title: "Client review" };
