import Link from "next/link";
import { requireAffiliate } from "@/lib/affiliate";
import { todayIso } from "@/lib/leave";
import { issueHref, visibleIssues } from "@/lib/watch";

export default async function WatchPage() {
  const a = await requireAffiliate();
  const { from, issues } = await visibleIssues(a, await todayIso());
  const groups = [["Look at these first", issues.filter((i) => i.high)], ["Also worth a look", issues.filter((i) => !i.high)]] as const;
  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <p className="text-sm text-gray-600">
        Unusual changes in validations from {from} on, checked against the months before. A flag means someone should look, not that something is wrong. It goes away when the figures change or the month is older than three months.
      </p>
      {groups.map(([title, list]) => list.length > 0 && (
        <section key={title} className="flex flex-col gap-3">
          <h2 className="card-title">{title} ({list.length})</h2>
          <ul className="space-y-2.5">
            {list.map((i) => (
              <li key={i.key} className="card space-y-1 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className={`font-semibold ${i.high ? "text-red-700" : ""}`}>{i.title}</span>
                  <Link className="link text-xs" href={`/ai?q=${encodeURIComponent(`Explain this flag: ${i.title}, ${i.label}`)}`}>Ask why</Link>
                </div>
                <Link className="link" href={issueHref(i)}>{i.label}</Link>
                <p className="text-gray-600">{i.detail}</p>
              </li>
            ))}
          </ul>
        </section>
      ))}
      {!issues.length && <p className="card text-sm text-gray-600">Nothing unusual right now.</p>}
    </div>
  );
}

export const metadata = { title: "Campaign watch" };
