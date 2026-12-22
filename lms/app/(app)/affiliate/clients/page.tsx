import Link from "next/link";
import { redirect } from "next/navigation";
import { requireAffiliate } from "@/lib/affiliate";
import { HOW_SCORED, LEVEL_LABEL, type Level } from "@/lib/client-health";
import { clientHealth } from "@/lib/clients";
import { todayIso } from "@/lib/leave";
import { seesMargins } from "@/lib/watch";

const TONE: Record<Level, string> = { AT_RISK: "bg-red-50 text-red-800", WATCH: "bg-brand-50 text-brand-700", HEALTHY: "bg-char text-paper", NO_DATA: "bg-gray-100 text-gray-600" };

export default async function ClientsPage() {
  const a = await requireAffiliate();
  if (!seesMargins(a)) redirect("/dashboard");
  const { from, to, clients } = await clientHealth(await todayIso());
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <p className="text-sm text-gray-600">
        Each client&apos;s score out of 100, worst first, from validations for {from} to {to} and their invoices. A low score means someone should look at the account; it doesn&apos;t say why the client acted that way.
      </p>
      <details className="card text-sm">
        <summary className="cursor-pointer font-semibold">How it&apos;s scored and who sees it</summary>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-gray-600">
          {HOW_SCORED.map(([name, how]) => <li key={name}><b>{name}:</b> {how}</li>)}
          <li>The four count equally. One with no data is left out. Healthy is 75 or more, At risk is under 50. One check under 40% keeps a client at Watch or below; two make it At risk.</li>
          <li>Meetings, messages and staff performance are not scored.</li>
          <li>Admins, Finance and Leadership see this page. Finance and Leadership get a bell notification when a client drops a level.</li>
        </ul>
      </details>
      <ul className="space-y-3">
        {clients.map((c) => (
          <li key={c.clientId} className="card space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="card-title">{c.client}</h2>
              <span className={`pill ${TONE[c.level]}`}>{LEVEL_LABEL[c.level]}</span>
              {c.score != null && <span className="font-mono text-sm font-bold">{c.score}/100</span>}
              <span className="ml-auto flex gap-4 text-xs">
                <Link className="link" href={`/ai?q=${encodeURIComponent(`Explain the health score of ${c.client} and what to do next`)}`}>Ask why</Link>
                <Link className="link" href={`/affiliate/clients/${c.clientId}`}>Review pack</Link>
              </span>
            </div>
            {c.level !== "NO_DATA" && (
              <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                {c.factors.map((f) => (
                  <div key={f.name}>
                    <dt className="font-semibold">{f.name} <span className={`font-mono text-xs ${f.score != null && f.score < 0.4 ? "text-red-700" : "text-gray-500"}`}>{f.score == null ? "no data" : `${Math.round(f.score * 100)}%`}</span></dt>
                    <dd className="text-gray-600">{f.reason}</dd>
                  </div>
                ))}
              </dl>
            )}
          </li>
        ))}
        {!clients.length && <li className="card text-sm text-gray-600">No active clients yet.</li>}
      </ul>
    </div>
  );
}

export const metadata = { title: "Client health" };
