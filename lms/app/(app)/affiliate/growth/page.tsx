import Link from "next/link";
import { requireAffiliate } from "@/lib/affiliate";
import { LEVEL_LABEL } from "@/lib/client-health";
import { growth } from "@/lib/clients";
import { HOW_FOUND } from "@/lib/growth";
import { todayIso } from "@/lib/leave";
import { seesMargins } from "@/lib/watch";

export default async function GrowthPage() {
  const a = await requireAffiliate("SALES");
  const ideas = await growth(await todayIso(), seesMargins(a));
  return (
    <div className="flex max-w-4xl flex-col gap-4">
      <p className="text-sm text-gray-600">
        Where our own Sales validations suggest a client could do more with us. These are ideas to check, not forecasts. Before you offer anything, ask Finance about the campaign&apos;s margin and the client&apos;s payments, and Delivery whether publishers can supply it.
      </p>
      <details className="card text-sm">
        <summary className="cursor-pointer font-semibold">How ideas are found</summary>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-gray-600">
          {HOW_FOUND.map(([name, how]) => <li key={name}><b>{name}:</b> {how}</li>)}
          <li>Each needs at least 100 approved conversions. Clients with an open dispute are left out until it&apos;s settled.</li>
        </ul>
      </details>
      <ul className="space-y-3">
        {ideas.map((i) => (
          <li key={`${i.clientId}|${i.kind}|${i.about}`} className="card space-y-1.5 text-sm">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="card-title">{i.client}</h2>
              <span className="pill bg-brand-50 text-brand-700">{i.kind}</span>
              {i.health && <span className="text-xs text-gray-600">Client health: {LEVEL_LABEL[i.health]}</span>}
              <span className="ml-auto flex gap-4 text-xs">
                <Link className="link" href={`/ai?q=${encodeURIComponent(`Draft a short email to ${i.client} about this idea: ${i.kind.toLowerCase()}, ${i.about}`)}`}>Draft an email</Link>
                <Link className="link" href={`/affiliate/clients/${i.clientId}/contacts`}>Contacts</Link>
              </span>
            </div>
            <p className="font-semibold">{i.about}</p>
            <p className="text-gray-600">{i.why}</p>
          </li>
        ))}
        {!ideas.length && <li className="card text-sm text-gray-600">No ideas right now. They appear as clients&apos; monthly validations come in.</li>}
      </ul>
    </div>
  );
}

export const metadata = { title: "Growth ideas" };
