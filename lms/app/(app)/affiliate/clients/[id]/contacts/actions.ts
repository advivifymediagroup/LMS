"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { affiliateAccess, canManageContacts } from "@/lib/affiliate";
import { writeAudit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { CONTACT_ROLES } from "@/lib/contact-rules";
import { db } from "@/lib/db";
import { fromIso, todayIso } from "@/lib/leave";
import type { FormState } from "../../../../admin/actions";

const opt = (max: number, label: string) => z.string().trim().max(max, `${label} is too long.`).optional().transform((v) => v || null);
const Input = z.object({
  name: z.string().trim().min(1, "Enter the contact's name.").max(150, "The name is too long."),
  role: z.enum(CONTACT_ROLES.map(([k]) => k), "Pick what they do for us."),
  jobTitle: opt(150, "The job title"),
  email: z.union([z.literal("").transform(() => null), z.email("Enter a valid email address.").max(200)]),
  phone: opt(40, "The phone number"),
  note: opt(1000, "The note"),
  lastContact: z.union([z.literal("").transform(() => null), z.iso.date("Enter a valid date.")]),
});

async function manager() {
  const a = await affiliateAccess(await requireUser());
  return canManageContacts(a) ? a.user : null;
}
const refresh = (advertiserId: number) => { revalidatePath(`/affiliate/clients/${advertiserId}/contacts`); revalidatePath("/affiliate/directory"); };
// The audit log says who changed which client's contacts, never the contact's details: it outlives a deleted contact.
const audit = (actorId: number, action: string, id: number, advertiserId: number) =>
  writeAudit(db, { actorId, action, entityType: "CLIENT_CONTACT", entityId: id, metadata: { advertiserId } });

export async function saveContact(advertiserId: number, id: number | null, _: FormState, form: FormData): Promise<FormState> {
  const me = await manager();
  if (!me) return { error: "You can't change client contacts." };
  const p = Input.safeParse(Object.fromEntries(form));
  if (!p.success) return { error: p.error.issues[0].message };
  if (p.data.lastContact && p.data.lastContact > (await todayIso())) return { error: "The last conversation can't be in the future." };
  const data = { ...p.data, lastContact: p.data.lastContact ? fromIso(p.data.lastContact) : null };
  if (id != null) {
    const { count } = await db.clientContact.updateMany({ where: { id, advertiserId }, data });
    if (!count) return { error: "That contact no longer exists." };
    await audit(me.id, "UPDATE", id, advertiserId);
  } else {
    if (!(await db.advertiser.findUnique({ where: { id: advertiserId }, select: { id: true } }))) return { error: "That client no longer exists." };
    const row = await db.clientContact.create({ data: { ...data, advertiserId } });
    await audit(me.id, "CREATE", row.id, advertiserId);
  }
  refresh(advertiserId);
  return { ok: id == null ? `Added ${data.name}.` : "Saved." };
}

export async function deleteContact(advertiserId: number, id: number) {
  const me = await manager();
  if (!me) return;
  const { count } = await db.clientContact.deleteMany({ where: { id, advertiserId } });
  if (count) await audit(me.id, "DELETE", id, advertiserId);
  refresh(advertiserId);
}

export async function spokeToday(advertiserId: number, id: number) {
  const me = await manager();
  if (!me) return;
  const { count } = await db.clientContact.updateMany({ where: { id, advertiserId }, data: { lastContact: fromIso(await todayIso()) } });
  if (count) await audit(me.id, "UPDATE", id, advertiserId);
  refresh(advertiserId);
}
