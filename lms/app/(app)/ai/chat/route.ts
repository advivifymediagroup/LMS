import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { askAgent } from "@/lib/ai";
import { limited } from "@/lib/rate-limit";

const body = z.object({
  message: z.string().trim().min(1).max(2000),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(8000) })).max(20).default([]),
});

/** Minimal Ask Advivify endpoint: POST { message, history? } → { answer, runId } or { unavailable }. */
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me || me.mustChangePassword) return Response.json({ error: "Log in first." }, { status: 401 });
  if (limited(`ai:${me.id}`, 30, 60 * 60 * 1000)) return Response.json({ error: "Too many questions. Try again in an hour." }, { status: 429 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Send { message } as JSON." }, { status: 400 });
  return Response.json(await askAgent("ask", me, parsed.data.message, parsed.data.history));
}
