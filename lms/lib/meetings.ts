import type { Prisma, User } from "@prisma/client";
import { db } from "./db";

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
