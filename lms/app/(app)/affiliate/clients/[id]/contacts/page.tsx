import type { ClientContact } from "@prisma/client";
import Link from "next/link";
import { notFound } from "next/navigation";
import { canManageContacts, requireAffiliate } from "@/lib/affiliate";
import { CONTACT_ROLES } from "@/lib/contact-rules";
import { clientContacts } from "@/lib/clients";
import { todayIso } from "@/lib/leave";
import { toIso } from "@/lib/leave-days";
import { SubmitButton } from "../../../../../submit-button";
import { ActionForm } from "../../../../action-form";
import ConfirmDialog from "../../../../confirm-dialog";
import { deleteContact, saveContact, spokeToday } from "./actions";

export default async function ContactsPage({ params }: PageProps<"/affiliate/clients/[id]/contacts">) {
  const a = await requireAffiliate("SALES");
  const id = Number((await params).id), today = await todayIso();
  const c = Number.isInteger(id) && id > 0 && id < 2 ** 31 ? await clientContacts(id, today) : null;
  if (!c) notFound();
  const can = canManageContacts(a);
  return (
    <div className="flex max-w-4xl flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="h1">{c.client}</h1>
        <Link className="link ml-auto text-sm" href={`/affiliate/clients/${id}`}>Review pack</Link>
      </div>
      <p className="text-sm text-gray-600">Who we deal with at this client. Sales, Finance, Leadership and admins can see this. Save work details only, and nothing private about a person.</p>
      {c.gaps.length > 0 && (
        <section className="card space-y-1.5 text-sm">
          <h2 className="card-title">What&apos;s missing</h2>
          <ul className="list-disc space-y-1 pl-5">{c.gaps.map((g) => <li key={g}>{g}</li>)}</ul>
        </section>
      )}
      {CONTACT_ROLES.map(([role, label]) => {
        const people = c.contacts.filter((x) => x.role === role);
        return people.length ? (
          <section key={role} className="flex flex-col gap-3">
            <h2 className="card-title">{label}</h2>
            <ul className="grid gap-3 sm:grid-cols-2">
              {people.map((p) => (
                <li key={p.id} className="card space-y-2 text-sm">
                  <p><b>{p.name}</b>{p.jobTitle && <span className="text-gray-600">, {p.jobTitle}</span>}</p>
                  {p.email && <p className="break-all"><a className="link" href={`mailto:${p.email}`}>{p.email}</a></p>}
                  {p.phone && <p>{p.phone}</p>}
                  {p.note && <p className="whitespace-pre-wrap text-gray-600">{p.note}</p>}
                  <p className="text-xs text-gray-500">{p.lastContact ? `Last spoken to ${toIso(p.lastContact)}` : "No conversation date saved"}</p>
                  {can && (
                    <>
                      <div className="flex flex-wrap gap-2">
                        <form action={spokeToday.bind(null, id, p.id)}><SubmitButton className="btn btn-sm" pendingText="…">Spoke today</SubmitButton></form>
                        <ConfirmDialog title={`Delete ${p.name}?`} description="Their details are removed for good." confirmText="Delete" triggerClassName="btn btn-sm" action={deleteContact.bind(null, id, p.id)} />
                      </div>
                      <details><summary className="cursor-pointer text-xs font-semibold">Edit</summary><ContactForm key={+p.updatedAt} clientId={id} today={today} contact={p} /></details>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ) : null;
      })}
      {can && <section className="card"><h2 className="card-title">Add a contact</h2><ContactForm clientId={id} today={today} /></section>}
    </div>
  );
}

function ContactForm({ clientId, today, contact: c }: { clientId: number; today: string; contact?: ClientContact }) {
  const f = (k: string) => `${k}-${c?.id ?? "new"}`;
  const text = (k: "name" | "jobTitle" | "phone", label: string, max: number, required = false) => (
    <div><label className="label" htmlFor={f(k)}>{label}</label><input className="input" id={f(k)} name={k} maxLength={max} required={required} defaultValue={c?.[k] ?? ""} /></div>
  );
  return (
    <ActionForm action={saveContact.bind(null, clientId, c?.id ?? null)} submit={c ? "Save" : "Add contact"} className="mt-3 space-y-3" submitClass="btn btn-sm btn-primary">
      <div className="grid gap-2.5 sm:grid-cols-2">
        {text("name", "Name", 150, true)}
        <div>
          <label className="label" htmlFor={f("role")}>What they do for us</label>
          <select className="input" id={f("role")} name="role" required defaultValue={c?.role ?? ""}>
            <option value="" disabled>Choose…</option>
            {CONTACT_ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        {text("jobTitle", "Job title", 150)}
        <div><label className="label" htmlFor={f("email")}>Work email</label><input className="input" type="email" id={f("email")} name="email" maxLength={200} defaultValue={c?.email ?? ""} /></div>
        {text("phone", "Work phone", 40)}
        <div><label className="label" htmlFor={f("last")}>Last spoken to</label><input className="input" type="date" id={f("last")} name="lastContact" max={today} defaultValue={c?.lastContact ? toIso(c.lastContact) : ""} /></div>
      </div>
      <div><label className="label" htmlFor={f("note")}>Note</label><textarea className="input" id={f("note")} name="note" rows={2} maxLength={1000} defaultValue={c?.note ?? ""} placeholder="e.g. Prefers email; signs off the monthly numbers" /></div>
    </ActionForm>
  );
}

export const metadata = { title: "Client contacts" };
