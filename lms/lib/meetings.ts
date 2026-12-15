import { createHash } from "node:crypto";
import type { Prisma, User } from "@prisma/client";
import { summarizeMeeting } from "./ai";
import { writeAudit } from "./audit";
import { db } from "./db";
import { fromIso } from "./leave";
import { toIso } from "./leave-days";

export const MAX_TRANSCRIPT = 300_000; // about 3 hours of talk

/** People this user may assign a task to (the task form's rule): admins anyone active, leads their team, others themselves. */
export const assignablePeople = (me: User) =>
  db.user.findMany({
    where: { isActive: true, ...(me.role === "ADMIN" ? {} : me.role === "LEAD" ? { departmentId: me.departmentId ?? -1 } : { id: me.id }) },
    select: { id: true, name: true, departmentId: true },
    orderBy: { name: "asc" },
  });

/** A meeting the user may open (their own; admins all), or null. */
export async function visibleMeeting(me: User, id: number) {
  const m = Number.isInteger(id) ? await db.meeting.findUnique({ where: { id }, include: { owner: { select: { name: true } } } }) : null;
  return m && (m.ownerId === me.id || me.role === "ADMIN") ? m : null;
}

export type ActionItemPayload = { title: string; assigneeId: number | null; ownerName: string; dueDate: string | null; priority: "LOW" | "MED" | "HIGH"; quote: string };
export const payloadOf = (p: Prisma.JsonValue) => p as ActionItemPayload;

/** Summarises a saved meeting and proposes its action items. Returns a message if the AI couldn't. */
export async function summarize(me: User, meetingId: number): Promise<string | null> {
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

/** Saves a transcript as the user's meeting (logged), then summarises it. `problem` says why it wasn't summarised. */
export async function saveMeeting(me: User, input: { title: string; date: string; transcript: string; source: string }) {
  const m = await db.$transaction(async (tx) => {
    const m = await tx.meeting.create({ data: { title: input.title, date: fromIso(input.date), ownerId: me.id, source: input.source, transcript: input.transcript } });
    await writeAudit(tx, { actorId: me.id, action: "CREATE", entityType: "MEETING", entityId: m.id, after: { title: m.title, date: input.date, source: input.source, characters: input.transcript.length } });
    return m;
  });
  return { id: m.id, problem: await summarize(me, m.id) };
}

export const hashNotesKey = (key: string) => createHash("sha256").update(key).digest("hex");
