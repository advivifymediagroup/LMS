"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { Prisma, User } from "@prisma/client";
import { requireUser } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import { fromIso } from "@/lib/leave";
import { toIso } from "@/lib/leave-days";
import { summarizeMeeting } from "@/lib/ai";
import { docxText } from "@/lib/docx-text";
import { assignablePeople, payloadOf, visibleMeeting, type ActionItemPayload } from "@/lib/meetings";
import { checkTaskScope } from "@/lib/task-scope";
import type { FormState } from "../admin/actions";

const MAX_CHARS = 300_000; // about 3 hours of talk
const FILES = /\.(txt|vtt|srt|docx)$/i;

/** Summarises a saved meeting and proposes its action items. Returns a message if the AI couldn't. */
async function summarize(me: User, meetingId: number): Promise<string | null> {
  const m = await db.meeting.findUniqueOrThrow({ where: { id: meetingId } });
  const people = await assignablePeople(me);
  const r = await summarizeMeeting(me, { title: m.title, date: toIso(m.date), transcript: m.transcript }, people.map((p) => p.name));
  if ("unavailable" in r) return r.unavailable;
  const items: ActionItemPayload[] = r.summary.action_items.map((a) => ({
    title: a.title.slice(0, 200),
    assigneeId: people.find((p) => p.name.toLowerCase() === a.owner_name.trim().toLowerCase())?.id ?? null,
    ownerName: a.owner_name,
    dueDate: /^\d{4}-\d{2}-\d{2}$/.test(a.due_date) ? a.due_date : null,
    priority: a.priority,
    quote: a.quote.slice(0, 500),
  }));
  await db.$transaction([
    db.meeting.update({ where: { id: meetingId }, data: { summary: r.summary as Prisma.InputJsonValue, rating: null, ratingNote: null } }),
    db.aiProposal.deleteMany({ where: { meetingId, status: "PENDING" } }),
    db.aiProposal.createMany({ data: items.map((payload) => ({ agent: "meetings", runId: r.runId, askerId: me.id, kind: "TASK", meetingId, payload })) }),
  ]);
  return null;
}

const MeetingInput = z.object({
  title: z.string().trim().min(3, "Give the meeting a title.").max(200),
  date: z.iso.date("Pick the meeting date."),
});

export async function createMeeting(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireUser();
  const parsed = MeetingInput.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const file = form.get("file");
  let transcript = String(form.get("transcript") ?? "").trim();
  if (file instanceof File && file.size > 0) {
    if (!FILES.test(file.name)) return { error: "Upload a .docx, .txt, .vtt or .srt transcript, or paste the text." };
    if (/\.docx$/i.test(file.name)) {
      const text = docxText(Buffer.from(await file.arrayBuffer()));
      if (text == null) return { error: "That Word file couldn't be read. Download the transcript again, or save it as .txt." };
      transcript = text.trim();
    } else transcript = (await file.text()).trim();
  }
  if (transcript.length < 50) return { error: "Paste the transcript or upload a transcript file." };
  if (transcript.length > MAX_CHARS) return { error: "That transcript is too long. Split it into parts of about 3 hours or less." };

  const m = await db.$transaction(async (tx) => {
    const m = await tx.meeting.create({ data: { title: parsed.data.title, date: fromIso(parsed.data.date), ownerId: me.id, source: "upload", transcript } });
    await writeAudit(tx, { actorId: me.id, action: "CREATE", entityType: "MEETING", entityId: m.id, after: { title: m.title, date: parsed.data.date, characters: transcript.length } });
    return m;
  });
  const problem = await summarize(me, m.id);
  redirect(`/meetings/${m.id}${problem ? `?error=${encodeURIComponent(`Saved, but not summarised: ${problem}`)}` : ""}`);
}

export async function resummarize(id: number) {
  const me = await requireUser();
  if (!(await visibleMeeting(me, id))) redirect("/meetings");
  const problem = await summarize(me, id);
  revalidatePath(`/meetings/${id}`);
  if (problem) redirect(`/meetings/${id}?error=${encodeURIComponent(problem)}`);
}

const Rating = z.object({ rating: z.enum(["ACCURATE", "MISSED", "WRONG"], "Pick a rating."), note: z.string().trim().max(1000) });

export async function rateSummary(id: number, _: FormState, form: FormData): Promise<FormState> {
  const me = await requireUser();
  const m = await visibleMeeting(me, id);
  if (!m || m.ownerId !== me.id) return { error: "Only the meeting owner can rate its summary." };
  const parsed = Rating.safeParse({ rating: form.get("rating"), note: form.get("note") ?? "" });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  await db.meeting.update({ where: { id }, data: { rating: parsed.data.rating, ratingNote: parsed.data.note || null } });
  revalidatePath(`/meetings/${id}`);
  return { ok: "Thanks, your rating is saved." };
}

/** Loads a pending action item on a meeting this user owns (admins: any). */
async function pendingItem(me: User, proposalId: number) {
  const p = await db.aiProposal.findUnique({ where: { id: proposalId } });
  if (!p || p.status !== "PENDING" || !p.meetingId) return null;
  const m = await visibleMeeting(me, p.meetingId);
  return m ? { p, m } : null;
}

const TaskFromItem = z.object({
  title: z.string().trim().min(3, "Title needs at least 3 characters.").max(200),
  priority: z.enum(["LOW", "MED", "HIGH"]),
  dueDate: z.union([z.iso.date(), z.literal("")]).transform((v) => (v ? fromIso(v) : null)),
  assigneeId: z.union([z.coerce.number().int().positive(), z.literal("")]).transform((v) => (v ? v : null)),
});

/** The owner confirms an action item: it becomes a normal task, checked by the task form's rules and logged. */
export async function approveActionItem(proposalId: number, _: FormState, form: FormData): Promise<FormState> {
  const me = await requireUser();
  const found = await pendingItem(me, proposalId);
  if (!found) return { error: "This action item was already handled." };
  const parsed = TaskFromItem.safeParse({ title: form.get("title"), priority: form.get("priority"), dueDate: form.get("dueDate") ?? "", assigneeId: form.get("assigneeId") ?? "" });
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { assigneeId, ...data } = parsed.data;
  const assignee = assigneeId ? await db.user.findUnique({ where: { id: assigneeId } }) : null;
  const departmentId = assignee?.departmentId ?? me.departmentId;
  if (!departmentId) return { error: "Pick who will do it: you aren't in a team, so the task needs an assignee." };
  const problem = await checkTaskScope(me, departmentId, assigneeId);
  if (problem) return { error: problem };
  const { m } = found;
  const quote = payloadOf(found.p.payload).quote;

  const claimed = await db.$transaction(async (tx) => {
    // Only one click wins if the owner double-submits.
    const { count } = await tx.aiProposal.updateMany({ where: { id: proposalId, status: "PENDING" }, data: { status: "APPROVED", decidedById: me.id, decidedAt: new Date() } });
    if (!count) return false;
    const t = await tx.task.create({
      data: {
        ...data,
        assigneeId,
        departmentId,
        description: `From the meeting "${m.title}" on ${toIso(m.date)}: /meetings/${m.id}${quote ? `\n\n"${quote}"` : ""}`,
        createdById: me.id,
      },
    });
    await writeAudit(tx, { actorId: me.id, targetUserId: t.assigneeId, action: "CREATE", entityType: "TASK", entityId: t.id, after: t, metadata: { fromMeeting: m.id, proposal: proposalId } });
    return true;
  });
  if (!claimed) return { error: "This action item was already handled." };
  revalidatePath("/", "layout");
  return { ok: "Task created." };
}

export async function dismissActionItem(proposalId: number) {
  const me = await requireUser();
  const found = await pendingItem(me, proposalId);
  if (!found) return;
  await db.aiProposal.updateMany({ where: { id: proposalId, status: "PENDING" }, data: { status: "REJECTED", decidedById: me.id, decidedAt: new Date() } });
  revalidatePath(`/meetings/${found.m.id}`);
}

/** Deletes the transcript, its summary and open action items. Tasks already created stay. */
export async function deleteMeeting(id: number) {
  const me = await requireUser();
  const m = await visibleMeeting(me, id);
  if (!m) redirect("/meetings");
  await db.$transaction(async (tx) => {
    await tx.aiProposal.deleteMany({ where: { meetingId: id, status: "PENDING" } });
    await tx.meeting.delete({ where: { id } });
    await writeAudit(tx, { actorId: me.id, action: "DELETE", entityType: "MEETING", entityId: id, before: { title: m.title, date: toIso(m.date), owner: m.ownerId } });
  });
  revalidatePath("/meetings");
  redirect("/meetings");
}
