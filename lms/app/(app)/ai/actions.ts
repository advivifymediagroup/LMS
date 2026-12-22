"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import type { FormState } from "../admin/actions";
import { ChangeError, applyTaskChange } from "@/lib/task-changes";

const VALUES = ["UP", "DOWN", "WRONG_NUMBER"] as const;

/** The asker's rating of one Ask Advivify answer. Only their own answers; the latest rating wins. */
export async function rateAnswer(runId: number, value: (typeof VALUES)[number]) {
  const me = await requireUser();
  if (!Number.isInteger(runId) || !VALUES.includes(value)) return;
  await db.aiRun.updateMany({ where: { id: runId, userId: me.id, agent: "ask" }, data: { feedback: value } });
}

/** The asker confirms a change the assistant suggested: it's checked again, saved and logged as theirs. */
export async function confirmChange(id: number): Promise<{ link: string } | { error: string }> {
  const me = await requireUser();
  if (!Number.isInteger(id)) return { error: "This change was already handled." };
  try {
    const done = await applyTaskChange(me, id);
    revalidatePath("/", "layout");
    return done;
  } catch (e) {
    if (e instanceof ChangeError) return { error: e.message };
    throw e;
  }
}

/** Saves (or, when empty, removes) the sample of the asker's own writing that drafts copy the tone of. */
export async function saveStyle(_: FormState, form: FormData): Promise<FormState> {
  const me = await requireUser();
  const sample = String(form.get("sample") ?? "").trim();
  if (sample.length > 3000) return { error: "Keep it under 3,000 characters." };
  if (sample) await db.writingStyle.upsert({ where: { userId: me.id }, update: { sample }, create: { userId: me.id, sample } });
  else await db.writingStyle.deleteMany({ where: { userId: me.id } });
  revalidatePath("/ai");
  return { ok: sample ? "Saved. New drafts will match it." : "Removed." };
}

export async function dismissChange(id: number) {
  const me = await requireUser();
  if (!Number.isInteger(id)) return;
  await db.aiProposal.updateMany({ where: { id, askerId: me.id, agent: "ask", status: "PENDING" }, data: { status: "REJECTED", decidedById: me.id, decidedAt: new Date() } });
}
