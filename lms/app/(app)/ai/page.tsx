import { requireUser } from "@/lib/auth";
import { agentBlocked } from "@/lib/ai";
import { db } from "@/lib/db";
import { ActionForm } from "../action-form";
import { saveStyle } from "./actions";
import { Chat } from "./chat";

export default async function AskPage({ searchParams }: PageProps<"/ai">) {
  const me = await requireUser();
  const { q } = await searchParams;
  const [blocked, style] = await Promise.all([agentBlocked("ask"), db.writingStyle.findUnique({ where: { userId: me.id } })]);
  return (
    <div className="max-w-3xl space-y-4">
      <p className="text-sm text-gray-600">
        Ask about tasks, validations, payouts, margins and meeting notes, update tasks, or get a message drafted. Answers only use what you can already see in the portal, and link to the records used.
        Check important numbers on the linked page.
      </p>
      {blocked ? <p className="card text-sm text-gray-600">{blocked}</p> : <Chat key={String(q)} initial={typeof q === "string" ? q.slice(0, 500) : ""} />}
      <details className="card text-sm">
        <summary className="cursor-pointer font-semibold">My writing style{style ? " (on)" : ""}</summary>
        <ActionForm action={saveStyle} submit="Save" className="mt-3 space-y-3" submitClass="btn btn-sm btn-primary">
          <label className="label" htmlFor="sample">Paste a message or two you wrote, and drafts will match your tone</label>
          <textarea className="input" id="sample" name="sample" rows={6} maxLength={3000} defaultValue={style?.sample ?? ""} />
          <p className="text-xs text-gray-600">Take out client names, amounts and private details first. Other staff can&apos;t see it in the portal, but it&apos;s sent to the AI service with your questions. Clear the box and save to remove it.</p>
        </ActionForm>
      </details>
    </div>
  );
}
export const metadata = { title: "Ask Advivify" };
