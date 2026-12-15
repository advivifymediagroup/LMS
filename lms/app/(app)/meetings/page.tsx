import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { agentBlocked } from "@/lib/ai";
import { db } from "@/lib/db";
import { toIso } from "@/lib/leave-days";
import { ActionForm } from "../action-form";
import { createMeeting } from "./actions";

const RATING = { ACCURATE: "Accurate", MISSED: "Missed things", WRONG: "Wrong" } as const;

export default async function MeetingsPage() {
  const me = await requireUser();
  const [meetings, blocked] = await Promise.all([
    db.meeting.findMany({
      where: me.role === "ADMIN" ? {} : { ownerId: me.id },
      select: { id: true, title: true, date: true, rating: true, summary: true, owner: { select: { name: true } } },
      orderBy: [{ date: "desc" }, { id: "desc" }],
      take: 200,
    }),
    agentBlocked("meetings"),
  ]);
  const ids = meetings.map((m) => m.id);
  const open = await db.aiProposal.groupBy({ by: ["meetingId"], where: { meetingId: { in: ids }, status: "PENDING" }, _count: true });

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_420px]">
      <div className="space-y-3">
        <p className="text-sm text-gray-600">
          Add a transcript and get a summary, the decisions made and action items. Action items only become tasks when you confirm them.
          {me.role === "ADMIN" ? " As an admin you see everyone's meetings." : " Only you (and admins) can see your meetings."}
        </p>
        <div className="card overflow-x-auto p-0">
          <table className="table">
            <thead><tr><th>Date</th><th>Meeting</th>{me.role === "ADMIN" && <th>Owner</th>}<th>To confirm</th><th>Rating</th></tr></thead>
            <tbody>
              {meetings.map((m) => (
                <tr key={m.id} className="hover:bg-gray-50">
                  <td className="whitespace-nowrap">{toIso(m.date)}</td>
                  <td><Link href={`/meetings/${m.id}`} className="text-brand-600">{m.title}</Link>{!m.summary && <span className="ml-2 text-xs text-gray-500">not summarised</span>}</td>
                  {me.role === "ADMIN" && <td>{m.owner.name}</td>}
                  <td>{open.find((o) => o.meetingId === m.id)?._count || ""}</td>
                  <td>{m.rating ? RATING[m.rating as keyof typeof RATING] : ""}</td>
                </tr>
              ))}
              {!meetings.length && <tr><td colSpan={5} className="text-gray-500">No meetings yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <ActionForm action={createMeeting} submit="Save and summarise" className="card space-y-4 self-start">
        <p className="font-medium">Add a meeting</p>
        {blocked && <p className="text-sm text-gray-600">{blocked} The transcript will be saved without a summary.</p>}
        <div>
          <label className="label" htmlFor="title">Title</label>
          <input className="input" id="title" name="title" required minLength={3} maxLength={200} placeholder="Weekly sync with Acme" />
        </div>
        <div>
          <label className="label" htmlFor="date">Date</label>
          <input className="input" id="date" name="date" type="date" required />
        </div>
        <div>
          <label className="label" htmlFor="transcript">Transcript</label>
          <textarea className="input min-h-40" id="transcript" name="transcript" placeholder="Paste the transcript from Meet, Zoom or Teams" />
        </div>
        <div>
          <label className="label" htmlFor="file">Or upload a transcript file</label>
          <input className="input" id="file" name="file" type="file" accept=".docx,.txt,.vtt,.srt" />
          <p className="mt-1 text-xs text-gray-500">.docx, .txt, .vtt or .srt: in Google Meet open the transcript Doc and use File → Download; in Teams use the meeting&apos;s Transcript tab → Download. Summarising takes up to a minute or two.</p>
        </div>
      </ActionForm>
    </div>
  );
}
export const metadata = { title: "Meeting notes" };
