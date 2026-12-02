// Tools the agents can call. Each one reads data AS the asking person, through the same rules the pages use,
// so an agent can never see more than the person asking. Tools only read; changes go through AiProposal.
import type Anthropic from "@anthropic-ai/sdk";
import type { User } from "@prisma/client";
import { z } from "zod";
import { db } from "../db";
import { toIso } from "../leave-days";
import { canViewTask } from "../task-rules";

type Tool = { def: Anthropic.Beta.BetaTool; run: (me: User, input: unknown) => Promise<unknown> };

const listTasksInput = z.object({ status: z.enum(["open", "done", "all"]), limit: z.number().int().min(1).max(50) });

const listTasks: Tool = {
  def: {
    name: "list_tasks",
    description:
      "Lists portal tasks the asking person is allowed to see: their own, their team's, or every team's for admins. " +
      "Returns id, title, status, priority, due date, assignee, team and a link. Use it for any question about tasks, workload or what is due.",
    strict: true,
    input_schema: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["open", "done", "all"], description: "open = not done yet" },
        limit: { type: "integer", description: "Most tasks to return, 1 to 50" },
      },
      required: ["status", "limit"],
      additionalProperties: false,
    },
  },
  async run(me, input) {
    const { status, limit } = listTasksInput.parse(input);
    const visible = me.role === "ADMIN" ? {} : { OR: [{ assigneeId: me.id }, ...(me.departmentId ? [{ departmentId: me.departmentId }] : [])] };
    const statusWhere = status === "open" ? { status: { not: "DONE" as const } } : status === "done" ? { status: "DONE" as const } : {};
    const tasks = await db.task.findMany({
      where: { AND: [visible, statusWhere] },
      include: { assignee: { select: { name: true } }, department: { select: { name: true } } },
      orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { id: "desc" }],
      take: limit,
    });
    return tasks
      .filter((t) => canViewTask(me, t)) // same rule as the task pages; belt and braces over the query
      .map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority,
        due: t.dueDate ? toIso(t.dueDate) : null,
        assignee: t.assignee?.name ?? null,
        team: t.department?.name ?? null,
        link: `/tasks/${t.id}`,
      }));
  },
};

export const TOOLS: Record<string, Tool> = { list_tasks: listTasks };

/** Runs one tool call. Errors come back as text for the model, never thrown, so one bad call doesn't end the answer. */
export async function runTool(me: User, name: string, input: unknown): Promise<{ content: string; isError: boolean }> {
  const tool = TOOLS[name];
  if (!tool) return { content: `Unknown tool ${name}.`, isError: true };
  try {
    return { content: JSON.stringify(await tool.run(me, input)), isError: false };
  } catch (e) {
    return { content: e instanceof z.ZodError ? `Invalid input: ${e.issues[0]?.message}` : "The tool failed. Try again or answer without it.", isError: true };
  }
}
