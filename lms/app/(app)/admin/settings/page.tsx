import { requireUser } from "@/lib/auth";
import { getSetting } from "@/lib/leave";
import type { SmtpSettings } from "@/lib/mail";
import { db } from "@/lib/db";
import { AGENTS, monthStart } from "@/lib/ai/config";
import { ActionForm } from "../../action-form";
import { runJobsNow, saveAgentSetting, saveSettings, sendRemindersNow, sendTestEmail } from "../policy-actions";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default async function SettingsPage() {
  await requireUser(["ADMIN"]);
  const [workingDays, timezone, probationMonths, creditsFrom, notifyAlways, smtp, reminderDays] = await Promise.all([
    getSetting("workingDays", [1, 2, 3, 4, 5]),
    getSetting("timezone", "Asia/Kolkata"),
    getSetting("probationMonths", 3),
    getSetting("creditsFrom", ""),
    getSetting<string[]>("notifyAlways", []),
    getSetting<SmtpSettings | null>("smtp", null),
    getSetting("validationReminderDays", 7),
  ]);
  const aiRetentionMonths = await getSetting("aiRetentionMonths", 12);
  const watchChangePct = await getSetting("watchChangePct", 30);
  const [agentSettings, spend, ratings] = await Promise.all([
    db.agentSetting.findMany(),
    db.aiRun.groupBy({ by: ["agent"], where: { createdAt: { gte: monthStart() } }, _sum: { costUsd: true }, _count: true }),
    db.aiRun.groupBy({ by: ["agent", "feedback"], where: { createdAt: { gte: monthStart() }, feedback: { not: null } }, _count: true }),
  ]);
  const hasKey = !!process.env.ANTHROPIC_API_KEY;

  return (
    <div className="max-w-3xl space-y-6">
      <h1 className="h1">System settings</h1>
      <ActionForm action={saveSettings} submit="Save settings">
        <h2 className="font-medium">Company</h2>
        <div>
          <span className="label">Working days</span>
          <div className="flex flex-wrap gap-4">
            {DAYS.map((d, i) => (
              <label key={d} className="flex items-center gap-1 text-sm">
                <input type="checkbox" name="workingDays" value={i} defaultChecked={workingDays.includes(i)} /> {d}
              </label>
            ))}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="timezone">Timezone</label>
            <input className="input" id="timezone" name="timezone" defaultValue={timezone} required />
          </div>
          <div>
            <label className="label" htmlFor="probationMonths">Probation (months)</label>
            <input className="input" id="probationMonths" name="probationMonths" type="number" min={0} max={24} defaultValue={probationMonths} />
          </div>
          <div>
            <label className="label" htmlFor="creditsFrom">Automatic credits from</label>
            <input className="input" id="creditsFrom" name="creditsFrom" type="month" defaultValue={creditsFrom} required />
          </div>
        </div>
        <p className="text-xs text-gray-500">
          Monthly and yearly credits are only added from this month on; opening balances cover the time before it.
          Moving it earlier credits the missed months to everyone on the next run.
        </p>
        <div className="max-w-xs">
          <label className="label" htmlFor="validationReminderDays">Affiliate reminders after (days)</label>
          <input className="input" id="validationReminderDays" name="validationReminderDays" type="number" min={1} max={90} defaultValue={reminderDays} required />
          <p className="mt-1 text-xs text-gray-500">A validation left unresolved this long, or a publisher that hasn&apos;t acknowledged, sends a reminder in the portal.</p>
        </div>
        <div className="max-w-xs">
          <label className="label" htmlFor="watchChangePct">Campaign watch: flag volume changes of (%)</label>
          <input className="input" id="watchChangePct" name="watchChangePct" type="number" min={5} max={100} defaultValue={watchChangePct} required />
          <p className="mt-1 text-xs text-gray-500">Approved conversions that move this much from the month before are listed on the Campaign watch page and in the daily notification.</p>
        </div>
        <div className="max-w-xs">
          <label className="label" htmlFor="aiRetentionMonths">Keep meeting transcripts and AI logs (months)</label>
          <input className="input" id="aiRetentionMonths" name="aiRetentionMonths" type="number" min={1} max={60} defaultValue={aiRetentionMonths} required />
          <p className="mt-1 text-xs text-gray-500">Older meetings are deleted with their transcripts and unconfirmed action items, and what was looked up for AI questions is cleared. Tasks already created and AI cost figures stay.</p>
        </div>
        <div>
          <label className="label" htmlFor="notifyAlways">Always email on every application (HR, Finance)</label>
          <input className="input" id="notifyAlways" name="notifyAlways" defaultValue={notifyAlways.join(", ")} />
        </div>

        <h2 className="pt-2 font-medium">Email (SMTP)</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <label className="label" htmlFor="smtpHost">Host</label>
            <input className="input" id="smtpHost" name="smtpHost" defaultValue={smtp?.host} placeholder="smtp.gmail.com" />
          </div>
          <div>
            <label className="label" htmlFor="smtpPort">Port</label>
            <input className="input" id="smtpPort" name="smtpPort" type="number" defaultValue={smtp?.port ?? 587} />
          </div>
          <div>
            <label className="label" htmlFor="smtpUser">Username</label>
            <input className="input" id="smtpUser" name="smtpUser" defaultValue={smtp?.user} autoComplete="off" />
          </div>
          <div>
            <label className="label" htmlFor="smtpPass">Password</label>
            <input className="input" id="smtpPass" name="smtpPass" type="password" autoComplete="new-password"
              placeholder={smtp?.pass ? "Saved; leave blank to keep" : ""} />
          </div>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" name="smtpSecure" defaultChecked={smtp?.secure} /> Use TLS (port 465)
          </label>
          <div className="sm:col-span-3">
            <label className="label" htmlFor="smtpFrom">From</label>
            <input className="input" id="smtpFrom" name="smtpFrom" defaultValue={smtp?.from} placeholder="Leave Management <lms@company.com>" />
          </div>
        </div>
      </ActionForm>

      <div className="grid gap-4 sm:grid-cols-3">
        <ActionForm action={sendTestEmail} submit="Send test email" submitClass="btn">
          <p className="text-sm text-gray-600">Sends a test email to you with the saved settings.</p>
        </ActionForm>
        <ActionForm action={runJobsNow} submit="Run jobs now" submitClass="btn">
          <p className="text-sm text-gray-600">Credits and year-end run every hour automatically. Running again adds nothing twice.</p>
        </ActionForm>
        <ActionForm action={sendRemindersNow} submit="Send reminders now" submitClass="btn">
          <p className="text-sm text-gray-600">Approvers get a daily digest of pending requests after 9:00.</p>
        </ActionForm>
      </div>

      <h2 className="pt-2 font-medium">AI agents</h2>
      {!hasKey && <p className="text-sm text-gray-600">No Claude API key is set on the server, so every agent is off until one is added.</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        {Object.entries(AGENTS).map(([agent, label]) => {
          const s = agentSettings.find((a) => a.agent === agent);
          const used = spend.find((r) => r.agent === agent);
          return (
            <ActionForm key={agent} action={saveAgentSetting.bind(null, agent)} submit="Save" submitClass="btn">
              <p className="font-medium">{label}</p>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="enabled" defaultChecked={s?.enabled ?? false} /> On
              </label>
              <div>
                <label className="label" htmlFor={`cap-${agent}`}>Monthly limit (USD)</label>
                <input className="input" id={`cap-${agent}`} name="monthlyCapUsd" type="number" min={0} max={1000} step="0.01" defaultValue={Number(s?.monthlyCapUsd ?? 10)} required />
              </div>
              <p className="text-xs text-gray-500">
                This month: ${Number(used?._sum.costUsd ?? 0).toFixed(2)} over {used?._count ?? 0} call(s). When the limit is reached it shows &ldquo;unavailable&rdquo; until next month.
              </p>
              {agent === "ask" && (
                <p className="text-xs text-gray-500">
                  Ratings this month: {(["UP", "DOWN", "WRONG_NUMBER"] as const).map((f) => `${ratings.find((r) => r.agent === agent && r.feedback === f)?._count ?? 0} ${{ UP: "helpful", DOWN: "not helpful", WRONG_NUMBER: "wrong number" }[f]}`).join(" · ")}
                </p>
              )}
            </ActionForm>
          );
        })}
      </div>
    </div>
  );
}
export const metadata = { title: "System settings" };
