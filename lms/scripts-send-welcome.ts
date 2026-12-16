// Go-live: gives each active user a new one-time password and emails it with their Employee ID.
// Each user's password is changed only if their email sends, so a failed send leaves their account as it was.
//   npx -y tsx@4.20.6 scripts-send-welcome.ts --dry-run          list who would get it
//   npx -y tsx@4.20.6 scripts-send-welcome.ts --only=AMG001,AMG002
//   npx -y tsx@4.20.6 scripts-send-welcome.ts --skip=ADMIN001     everyone except these
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { db } from "./lib/db";
import { sendMail } from "./lib/mail";
import { welcomeEmail } from "./lib/notify";
import { writeAudit } from "./lib/audit";

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1].split(",").map((s) => s.trim().toUpperCase());
const dryRun = process.argv.includes("--dry-run");
const only = arg("only");
const skip = arg("skip") ?? [];

async function main() {
  const smtp = await db.setting.findUnique({ where: { key: "smtp" } });
  if (!dryRun && !(smtp?.value as { host?: string } | null)?.host) throw new Error("SMTP isn't set up (Admin → Settings).");
  const users = (await db.user.findMany({ where: { isActive: true }, orderBy: { employeeId: "asc" } }))
    .filter((u) => (!only || only.includes(u.employeeId.toUpperCase())) && !skip.includes(u.employeeId.toUpperCase()))
    .filter((u) => u.email && !u.email.endsWith(".invalid"));
  console.log(`${dryRun ? "Would send to" : "Sending to"} ${users.length} users`);
  const failed: string[] = [];
  for (const u of users) {
    if (dryRun) { console.log(`  ${u.employeeId}  ${u.name}  ${u.email}`); continue; }
    const pw = crypto.randomBytes(6).toString("base64url") + "7a"; // same format as Admin → Reset password
    try {
      await db.$transaction(async (tx) => {
        await tx.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(pw, 10), mustChangePassword: true } });
        await writeAudit(tx, { targetUserId: u.id, action: "RESET_PASSWORD", entityType: "USER", entityId: u.id, metadata: { reason: "go-live welcome email" } });
        await sendMail(welcomeEmail(u, pw)); // throws → password change rolls back
      }, { timeout: 30_000 });
      console.log(`  sent    ${u.employeeId}  ${u.email}`);
    } catch (e) {
      failed.push(u.employeeId);
      console.log(`  FAILED  ${u.employeeId}  ${u.email}  ${(e as Error).message || (e as { code?: string }).code || e}`);
    }
  }
  if (failed.length) { console.log(`\n${failed.length} failed. Retry with --only=${failed.join(",")}`); process.exitCode = 1; }
}

main().finally(() => db.$disconnect());
