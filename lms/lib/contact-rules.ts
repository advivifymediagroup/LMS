// Client contacts: who they are and what's missing. Pure (tests load it directly).
import { daysBetween } from "./client-health.ts";

export const CONTACT_ROLES = [["DECISION_MAKER", "Decision maker"], ["DAY_TO_DAY", "Day to day"], ["FINANCE", "Finance and payments"], ["OTHER", "Other"]] as const;
export type ContactRole = (typeof CONTACT_ROLES)[number][0];
export const QUIET_DAYS = 45;

/** What to fix: missing roles, relying on one person, nobody spoken to lately. */
export function contactGaps(contacts: { role: ContactRole; lastContact: string | null }[], today: string): string[] {
  if (!contacts.length) return ["No contacts saved."];
  const gaps: string[] = [];
  if (contacts.length === 1) gaps.push("Only one contact. If they leave, we lose the relationship.");
  if (!contacts.some((c) => c.role === "DECISION_MAKER")) gaps.push("No decision maker saved.");
  if (!contacts.some((c) => c.role === "FINANCE")) gaps.push("No finance contact saved.");
  const last = contacts.flatMap((c) => c.lastContact ?? []).sort().at(-1);
  if (!last) gaps.push("No conversation dates saved.");
  else if (daysBetween(last, today) > QUIET_DAYS) gaps.push(`Nobody spoken to for ${daysBetween(last, today)} days (last on ${last}).`);
  return gaps;
}
