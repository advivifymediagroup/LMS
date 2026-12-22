import type { User } from "@prisma/client";
import { db } from "./db";

/** People this user may assign a task to (the task form's rule): admins anyone active, leads their team, others themselves. */
export const assignablePeople = (me: User) =>
  db.user.findMany({
    where: { isActive: true, ...(me.role === "ADMIN" ? {} : me.role === "LEAD" ? { departmentId: me.departmentId ?? -1 } : { id: me.id }) },
    select: { id: true, name: true, departmentId: true },
    orderBy: { name: "asc" },
  });

/** Checks the team and assignee are allowed for this user. Returns an error message or null. */
export async function checkTaskScope(me: User, departmentId: number, assigneeId: number | null) {
  if (me.role !== "ADMIN" && departmentId !== me.departmentId) return "You can only add tasks to your own team.";
  if (!(await db.department.findUnique({ where: { id: departmentId } }))) return "That team doesn't exist.";
  if (assigneeId) {
    const a = await db.user.findUnique({ where: { id: assigneeId } });
    if (!a?.isActive) return "Pick an active person to assign.";
    if (a.departmentId !== departmentId) return "The assignee must be in the task's team.";
    if (me.role === "EMPLOYEE" && a.id !== me.id) return "Only team leads and admins can assign tasks to someone else.";
  }
  return null;
}
