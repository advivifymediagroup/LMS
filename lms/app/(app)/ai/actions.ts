"use server";

import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

const VALUES = ["UP", "DOWN", "WRONG_NUMBER"] as const;

/** The asker's rating of one Ask Advivify answer. Only their own answers; the latest rating wins. */
export async function rateAnswer(runId: number, value: (typeof VALUES)[number]) {
  const me = await requireUser();
  if (!Number.isInteger(runId) || !VALUES.includes(value)) return;
  await db.aiRun.updateMany({ where: { id: runId, userId: me.id, agent: "ask" }, data: { feedback: value } });
}
