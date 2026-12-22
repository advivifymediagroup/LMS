// Task changes the assistant suggests. proposeX checks and describes a change without saving anything;
// applyTaskChange saves it once the person who asked confirms, re-checking the same rules the task pages use.
import type { Prisma, TaskPriority, TaskStatus, User } from "@prisma/client";
import { z } from "zod";
import { writeAudit } from "./audit";
import { db } from "./db";
import { fromIso } from "./leave";
import { toIso } from "./leave-days";
import { canEditTask, canMoveTask, canViewTask, completedAt, matchPerson, STATUS_LABELS } from "./task-rules";
import { assignablePeople, checkTaskScope } from "./task-scope";

/** A reason the person (or the model) can read. */
export class ChangeError extends Error {}

type Fields = { title?: string; status?: TaskStatus; priority?: TaskPriority; dueDate?: string | null; assigneeId?: number | null };
type Create = { title: string; description: string | null; priority: TaskPriority; dueDate: string | null; assigneeId: number; departmentId: number };
/** `from` is what the changed fields held when the change was proposed: if any moved since, confirming is refused. */
type Update = { taskId: number; set: Fields; from: Fields; note: string | null };
/** What the confirm card shows. */
export type Card = { title: string; lines: string[]; link: string | null };
export type Proposal = { card: Card } & ({ kind: "TASK"; payload: Create } | { kind: "TASK_UPDATE"; payload: Update });

const PRIORITY = { LOW: "Low", MED: "Medium", HIGH: "High" } as const;

export const NewTaskInput = z.object({
  title: z.string().trim().min(3).max(200),
  details: z.string().trim().max(4000),
  assignee: z.string().max(200),
  due_date: z.union([z.iso.date(), z.literal("")]),
  priority: z.enum(["LOW", "MED", "HIGH"]),
});

export const TaskUpdateInput = z.object({
  task_id: z.number().int().positive(),
  status: z.enum(["", "TODO", "DOING", "REVIEW", "DONE"]),
  due_date: z.union([z.iso.date(), z.enum(["", "none"])]),
  priority: z.enum(["", "LOW", "MED", "HIGH"]),
  title: z.union([z.string().trim().min(3).max(200), z.literal("")]),
  assignee: z.string().max(200),
  note: z.string().trim().max(2000),
});

async function findAssignee(me: User, name: string) {
  if (/^(me|myself)?$/i.test(name.trim())) return { id: me.id, name: me.name, departmentId: me.departmentId };
  const people = await assignablePeople(me);
  const p = matchPerson(people, name);
  if (p) return p;
  throw new ChangeError(
    me.role === "EMPLOYEE" ? "Only team leads and admins can assign tasks to someone else." : `No single person this user can assign tasks to matches "${name}". Ask for the full name.`,
  );
}

export async function proposeNewTask(me: User, input: unknown): Promise<Proposal> {
  const q = NewTaskInput.parse(input);
  const who = await findAssignee(me, q.assignee);
  const departmentId = who.departmentId ?? me.departmentId;
  if (!departmentId) throw new ChangeError("This person isn't in a team, so the task needs an assignee who is.");
  const problem = await checkTaskScope(me, departmentId, who.id);
  if (problem) throw new ChangeError(problem);
  return {
    kind: "TASK",
    payload: { title: q.title, description: q.details || null, priority: q.priority, dueDate: q.due_date || null, assigneeId: who.id, departmentId },
    card: {
      title: `New task: ${q.title}`,
      lines: [`Assigned to: ${who.name}`, `Due: ${q.due_date || "no date"}`, `Priority: ${PRIORITY[q.priority]}`, ...(q.details ? [`Details: ${q.details}`] : [])],
      link: null,
    },
  };
}

/** The task form's rules: the assignee may only move a task between statuses; anything else needs edit rights. */
async function checkUpdate(me: User, task: { createdById: number; assigneeId: number | null; departmentId: number | null }, p: Pick<Update, "set" | "note">) {
  const { status, ...rest } = p.set;
  if (status && !canMoveTask(me, task)) throw new ChangeError("This person can't change that task.");
  if (Object.keys(rest).length || p.note) {
    if (!canEditTask(me, task)) throw new ChangeError("This person can change that task's status but not its other details. Its creator, the team lead or an admin can.");
    if (!task.departmentId) throw new ChangeError("That task has no team yet. Set one on the task page first.");
    const problem = await checkTaskScope(me, task.departmentId, rest.assigneeId === undefined ? task.assigneeId : rest.assigneeId);
    if (problem) throw new ChangeError(problem);
  }
}

export async function proposeTaskUpdate(me: User, input: unknown): Promise<Proposal> {
  const q = TaskUpdateInput.parse(input);
  const task = await db.task.findUnique({ where: { id: q.task_id }, include: { assignee: { select: { name: true } } } });
  if (!task || !canViewTask(me, task)) throw new ChangeError("No task with that id that this person can see.");
  const set: Fields = {};
  const from: Fields = {};
  const lines: string[] = [];
  const due = task.dueDate ? toIso(task.dueDate) : null;
  if (q.status && q.status !== task.status) {
    set.status = q.status; from.status = task.status;
    lines.push(`Status: ${STATUS_LABELS[task.status]} → ${STATUS_LABELS[q.status]}`);
  }
  const newDue = q.due_date === "none" ? null : q.due_date;
  if (newDue !== "" && newDue !== due) {
    set.dueDate = newDue; from.dueDate = due;
    lines.push(`Due: ${due ?? "no date"} → ${newDue ?? "no date"}`);
  }
  if (q.priority && q.priority !== task.priority) {
    set.priority = q.priority; from.priority = task.priority;
    lines.push(`Priority: ${PRIORITY[task.priority]} → ${PRIORITY[q.priority]}`);
  }
  if (q.title && q.title !== task.title) {
    set.title = q.title; from.title = task.title;
    lines.push(`Title: ${task.title} → ${q.title}`);
  }
  if (q.assignee.trim()) {
    const who = await findAssignee(me, q.assignee);
    if (who.id !== task.assigneeId) {
      set.assigneeId = who.id; from.assigneeId = task.assigneeId;
      lines.push(`Assigned to: ${task.assignee?.name ?? "nobody"} → ${who.name}`);
    }
  }
  const note = q.note || null;
  if (note) lines.push(`Add note: ${note}`);
  if (!lines.length) throw new ChangeError("Nothing to change: the task already looks like that.");
  await checkUpdate(me, task, { set, note });
  return { kind: "TASK_UPDATE", payload: { taskId: task.id, set, from, note }, card: { title: task.title, lines, link: `/tasks/${task.id}` } };
}

/** Saves a change its asker confirmed. Throws ChangeError, saving nothing, if it no longer applies. */
export async function applyTaskChange(me: User, proposalId: number): Promise<{ link: string }> {
  const mine = { id: proposalId, askerId: me.id, agent: "ask", status: "PENDING" };
  const p = await db.aiProposal.findFirst({ where: mine });
  if (!p) throw new ChangeError("This change was already handled or has expired.");
  if (p.kind === "TASK") {
    const c = p.payload as Create;
    const problem = await checkTaskScope(me, c.departmentId, c.assigneeId);
    if (problem) throw new ChangeError(problem);
  }
  return db.$transaction(async (tx) => {
    // Only one click wins; any error below rolls this back.
    const { count } = await tx.aiProposal.updateMany({ where: mine, data: { status: "APPROVED", decidedById: me.id, decidedAt: new Date() } });
    if (!count) throw new ChangeError("This change was already handled.");
    const metadata = { fromAssistant: true, proposal: proposalId };

    if (p.kind === "TASK") {
      const c = p.payload as Create;
      const t = await tx.task.create({ data: { ...c, dueDate: c.dueDate ? fromIso(c.dueDate) : null, createdById: me.id } });
      await writeAudit(tx, { actorId: me.id, targetUserId: t.assigneeId, action: "CREATE", entityType: "TASK", entityId: t.id, after: t, metadata });
      return { link: `/tasks/${t.id}` };
    }

    const { taskId, set, from, note } = p.payload as Update;
    const before = await tx.task.findUnique({ where: { id: taskId } });
    if (!before) throw new ChangeError("That task no longer exists.");
    await checkUpdate(me, before, { set, note });
    const now: Fields = { title: before.title, status: before.status, priority: before.priority, dueDate: before.dueDate ? toIso(before.dueDate) : null, assigneeId: before.assigneeId };
    if ((Object.keys(from) as (keyof Fields)[]).some((k) => from[k] !== now[k])) throw new ChangeError("Someone changed this task in the meantime. Ask again to see the current details.");
    const { dueDate, ...rest } = set;
    const data: Prisma.TaskUncheckedUpdateInput = { ...rest };
    if (dueDate !== undefined) data.dueDate = dueDate ? fromIso(dueDate) : null;
    if (set.status) data.completedAt = completedAt(before.status, set.status, before.completedAt);
    if (note) {
      const text = `${before.description ? `${before.description}\n\n` : ""}${toIso(new Date())}, ${me.name}: ${note}`;
      if (text.length > 5000) throw new ChangeError("The task's description is full. Add the note on the task page.");
      data.description = text;
    }
    const after = await tx.task.update({ where: { id: taskId }, data });
    await writeAudit(tx, { actorId: me.id, targetUserId: after.assigneeId, action: "UPDATE", entityType: "TASK", entityId: taskId, before, after, metadata });
    return { link: `/tasks/${taskId}` };
  });
}
