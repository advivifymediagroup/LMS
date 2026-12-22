import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { MeetingSummary } from "@/lib/ai";
import { db } from "@/lib/db";
import { toIso } from "@/lib/leave-days";
import { payloadOf, visibleMeeting } from "@/lib/meetings";
import { assignablePeople } from "@/lib/task-scope";
import { SubmitButton } from "../../../submit-button";
import { ActionForm } from "../../action-form";
import ConfirmDialog from "../../confirm-dialog";
import { approveActionItem, deleteMeeting, dismissActionItem, rateSummary, resummarize } from "../actions";

export default async function MeetingPage({ params, searchParams }: PageProps<"/meetings/[id]">) {
  const me = await requireUser();
  const m = await visibleMeeting(me, Number((await params).id));
  if (!m) notFound();
  const { error } = await searchParams;
  const parsed = MeetingSummary.safeParse(m.summary);
  const summary = parsed.success ? parsed.data : null;
  const [items, people] = await Promise.all([
    db.aiProposal.findMany({ where: { meetingId: m.id }, include: { decidedBy: { select: { name: true } } }, orderBy: { id: "asc" } }),
    assignablePeople(me),
  ]);
  const owner = m.ownerId === me.id;

  return (
    <div className="max-w-4xl space-y-5">
      <Link href="/meetings" className="text-sm text-brand-600">← Meeting notes</Link>
      <div>
        <h1 className="h1">{m.title}</h1>
        <p className="text-sm text-gray-500">{toIso(m.date)} · {m.owner.name}</p>
      </div>
      {typeof error === "string" && <p className="error">{error}</p>}

      {summary ? (
        <div className="card space-y-3">
          <p className="font-medium">Summary</p>
          <p className="text-sm leading-relaxed">{summary.overview}</p>
          {summary.decisions.length > 0 && (
            <>
              <p className="font-medium">Decisions</p>
              <ul className="list-disc space-y-1 pl-5 text-sm">{summary.decisions.map((d, i) => <li key={i}>{d}</li>)}</ul>
            </>
          )}
          <p className="text-xs text-gray-500">Written by AI from the transcript. Check it before relying on it.</p>
        </div>
      ) : (
        <form action={resummarize.bind(null, m.id)} className="card flex flex-wrap items-center gap-3">
          <p className="flex-1 text-sm text-gray-600">This meeting hasn&apos;t been summarised yet.</p>
          <SubmitButton className="btn" pendingText="Summarising…">Summarise now</SubmitButton>
        </form>
      )}

      {items.length > 0 && (
        <div className="space-y-3">
          <p className="font-medium">Action items</p>
          {items.map((p) => {
            const a = payloadOf(p.payload);
            if (p.status !== "PENDING")
              return (
                <div key={p.id} className="card text-sm text-gray-600">
                  {a.title}: {p.status === "APPROVED" ? "made into a task" : "dismissed"}{p.decidedBy ? ` by ${p.decidedBy.name}` : ""}.
                </div>
              );
            return (
              <div key={p.id} className="card space-y-3">
                {a.quote && <p className="text-xs text-gray-500">&ldquo;{a.quote}&rdquo;{a.ownerName && !a.assigneeId ? ` · suggested owner: ${a.ownerName}` : ""}</p>}
                <ActionForm action={approveActionItem.bind(null, p.id)} submit="Create task" className="grid gap-3 sm:grid-cols-3 sm:items-end">
                  <div className="sm:col-span-3">
                    <label className="label" htmlFor={`t-${p.id}`}>Task</label>
                    <input className="input" id={`t-${p.id}`} name="title" defaultValue={a.title} required minLength={3} maxLength={200} />
                  </div>
                  <div>
                    <label className="label" htmlFor={`a-${p.id}`}>Assignee</label>
                    <select className="input" id={`a-${p.id}`} name="assigneeId" defaultValue={a.assigneeId ?? ""}>
                      <option value="">Unassigned</option>
                      {people.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor={`d-${p.id}`}>Due</label>
                    <input className="input" id={`d-${p.id}`} name="dueDate" type="date" defaultValue={a.dueDate ?? ""} />
                  </div>
                  <div>
                    <label className="label" htmlFor={`p-${p.id}`}>Priority</label>
                    <select className="input" id={`p-${p.id}`} name="priority" defaultValue={a.priority}>
                      <option value="LOW">Low</option><option value="MED">Medium</option><option value="HIGH">High</option>
                    </select>
                  </div>
                </ActionForm>
                <form action={dismissActionItem.bind(null, p.id)}>
                  <SubmitButton className="text-xs text-gray-500 underline hover:cursor-pointer" pendingText="Dismissing…">Dismiss</SubmitButton>
                </form>
              </div>
            );
          })}
        </div>
      )}

      {summary && owner && (
        <ActionForm action={rateSummary.bind(null, m.id)} submit="Save rating" submitClass="btn" className="card space-y-3">
          <p className="font-medium">How good is this summary?</p>
          <div className="flex flex-wrap gap-4 text-sm">
            {([["ACCURATE", "Accurate"], ["MISSED", "Missed things"], ["WRONG", "Got something wrong"]] as const).map(([v, label]) => (
              <label key={v} className="flex items-center gap-2"><input type="radio" name="rating" value={v} defaultChecked={m.rating === v} required /> {label}</label>
            ))}
          </div>
          <div>
            <label className="label" htmlFor="note">What was missed or wrong? (optional)</label>
            <textarea className="input" id="note" name="note" maxLength={1000} defaultValue={m.ratingNote ?? ""} />
          </div>
        </ActionForm>
      )}

      <details className="card">
        <summary className="cursor-pointer font-medium">Transcript</summary>
        <pre className="mt-3 max-h-[60vh] overflow-auto text-xs whitespace-pre-wrap">{m.transcript}</pre>
      </details>

      <div className="flex flex-wrap gap-3">
        {summary && (
          <form action={resummarize.bind(null, m.id)}>
            <SubmitButton className="btn" pendingText="Summarising…">Summarise again</SubmitButton>
          </form>
        )}
        <ConfirmDialog
          title="Delete this meeting?"
          description="This deletes the transcript, the summary and any action items not yet confirmed. Tasks already created stay. This can't be undone."
          confirmText="Delete meeting"
          triggerText="Delete meeting"
          triggerClassName="btn border-red-200 text-red-600 hover:bg-red-50"
          action={deleteMeeting.bind(null, m.id)}
        />
      </div>
    </div>
  );
}
export const metadata = { title: "Meeting" };
