import { z } from "zod";
import { db } from "@/lib/db";
import { MAX_TRANSCRIPT, hashNotesKey, saveMeeting } from "@/lib/meetings";
import { limited } from "@/lib/rate-limit";

// Called by the meeting-notes Chrome extension with its key, not the login cookie.
async function keyUser(req: Request) {
  const key = /^Bearer (mn_[\w-]{20,})$/.exec(req.headers.get("authorization") ?? "")?.[1];
  if (!key) return null;
  const user = await db.user.findUnique({ where: { notesKeyHash: hashNotesKey(key) } });
  return user?.isActive && !user.mustChangePassword ? user : null;
}

const NO_KEY = { error: "This extension key isn't valid. Create a new key on the portal's Meeting notes page." };

/** Lets the extension check its key: → { name }. */
export async function GET(req: Request) {
  const me = await keyUser(req);
  return me ? Response.json({ name: me.name }) : Response.json(NO_KEY, { status: 401 });
}

const body = z.object({
  title: z.string().trim().min(3).max(200),
  date: z.iso.date(),
  source: z.enum(["meet", "teams"]),
  transcript: z.string().trim().min(50, "The captions were too short to save.").max(MAX_TRANSCRIPT, "The captions are too long. Meetings over about 3 hours can't be saved in one go."),
});

/** POST { title, date, source, transcript } → { id, url, problem? } */
export async function POST(req: Request) {
  const me = await keyUser(req);
  if (!me) return Response.json(NO_KEY, { status: 401 });
  if (limited(`notes:${me.id}`, 20, 60 * 60 * 1000)) return Response.json({ error: "Too many meetings sent this hour. Try again later." }, { status: 429 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues[0].message }, { status: 400 });
  const { id, problem } = await saveMeeting(me, parsed.data);
  return Response.json({ id, url: `${process.env.APP_URL ?? new URL(req.url).origin}/meetings/${id}`, problem });
}
