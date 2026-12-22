import { z } from "zod";
import { currentUser } from "@/lib/auth";
import { askAgent } from "@/lib/ai";
import { limited } from "@/lib/rate-limit";

const body = z.object({
  message: z.string().trim().min(1).max(8000),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(8000) })).max(20).default([]),
});

/** Ask Advivify endpoint: POST { message, history? } → streamed lines, ending with { answer, runId, changes } or { unavailable }. */
export async function POST(req: Request) {
  const me = await currentUser();
  if (!me || me.mustChangePassword) return Response.json({ error: "Log in first." }, { status: 401 });
  if (limited(`ai:${me.id}`, 30, 60 * 60 * 1000)) return Response.json({ error: "Too many questions. Try again in an hour." }, { status: 429 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Send { message } as JSON." }, { status: 400 });
  // One JSON object per line: { delta } / { reset } while it's written, then the final reply (as askAgent returns it).
  const enc = new TextEncoder();
  const out = new ReadableStream({
    async start(c) {
      let open = true; // the person may close the page mid-answer; the run still finishes and is logged
      const send = (o: object) => {
        if (open) try { c.enqueue(enc.encode(JSON.stringify(o) + "\n")); } catch { open = false; }
      };
      send(await askAgent("ask", me, parsed.data.message, parsed.data.history, send).catch(() => ({ unavailable: "Something went wrong. Try again." })));
      if (open) c.close();
    },
  });
  return new Response(out, { headers: { "content-type": "application/x-ndjson", "cache-control": "no-store", "x-accel-buffering": "no" } });
}
