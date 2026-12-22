import { requireUser } from "@/lib/auth";
import { agentBlocked } from "@/lib/ai";
import { Chat } from "./chat";

export default async function AskPage({ searchParams }: PageProps<"/ai">) {
  await requireUser();
  const { q } = await searchParams;
  const blocked = await agentBlocked("ask");
  return (
    <div className="max-w-3xl space-y-4">
      <p className="text-sm text-gray-600">
        Ask about tasks, validations, payouts, margins and meeting notes, update tasks, or get a message drafted. Answers only use what you can already see in the portal, and link to the records used.
        Check important numbers on the linked page.
      </p>
      {blocked ? <p className="card text-sm text-gray-600">{blocked}</p> : <Chat key={String(q)} initial={typeof q === "string" ? q.slice(0, 500) : ""} />}
    </div>
  );
}
export const metadata = { title: "Ask Advivify" };
