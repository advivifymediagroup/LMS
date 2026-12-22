"use client";

import Link from "next/link";
import { Fragment, useRef, useState } from "react";
import { splitDrafts } from "@/lib/ai/draft";
import { confirmChange, dismissChange, rateAnswer } from "./actions";

type Change = { id: number; title: string; lines: string[]; link: string | null; state?: "saved" | "dismissed" };
type Turn = { role: "user" | "assistant"; content: string; runId?: number; failed?: boolean; changes?: Change[] };
type Rating = "UP" | "DOWN" | "WRONG_NUMBER";

const EXAMPLES = ["What tasks do I have open?", "Which of my tasks are overdue?", "Draft a short message to my team about this week's tasks", "Which publisher payouts are due?", "What was the margin by client last month?"];

/** **bold** and [text](/path) links. Only links inside the portal become links. */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g);
  return parts.map((p, i) => {
    const link = p.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    if (link) return link[2].startsWith("/") && !link[2].startsWith("//") ? <Link key={i} href={link[2]} className="text-brand-600 underline">{link[1]}</Link> : <Fragment key={i}>{link[1]}</Fragment>;
    if (/^\*\*[^*]+\*\*$/.test(p)) return <strong key={i}>{p.slice(2, -2)}</strong>;
    return <Fragment key={i}>{p}</Fragment>;
  });
}

/** Paragraphs and bullet lists: the only formatting the assistant is asked to use. */
function Answer({ text }: { text: string }) {
  const blocks: { list: boolean; lines: string[] }[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) { blocks.push({ list: false, lines: [] }); continue; }
    const item = line.match(/^(?:[-*•]|\d+\.)\s+(.*)$/);
    const last = blocks[blocks.length - 1];
    const list = !!item;
    const content = item ? item[1] : line.replace(/^#+\s*/, "");
    if (last && last.list === list && last.lines.length) last.lines.push(content);
    else blocks.push({ list, lines: [content] });
  }
  return (
    <div className="space-y-2 text-sm leading-relaxed">
      {blocks.filter((b) => b.lines.length).map((b, i) =>
        b.list ? (
          <ul key={i} className="list-disc space-y-1 pl-5">{b.lines.map((l, j) => <li key={j}><Inline text={l} /></li>)}</ul>
        ) : (
          <p key={i}>{b.lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}<Inline text={l} /></Fragment>)}</p>
        ),
      )}
    </div>
  );
}

function Feedback({ runId }: { runId: number }) {
  const [rated, setRated] = useState<Rating | null>(null);
  const rate = (v: Rating) => { setRated(v); void rateAnswer(runId, v); };
  const btn = (v: Rating, label: string) => (
    <button type="button" onClick={() => rate(v)} className={`rounded border px-2 py-0.5 hover:cursor-pointer ${rated === v ? "border-brand-500 bg-brand-50" : "border-gray-200 hover:bg-gray-50"}`} aria-pressed={rated === v}>
      {label}
    </button>
  );
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-600">
      {btn("UP", "Helpful")}
      {btn("DOWN", "Not helpful")}
      {btn("WRONG_NUMBER", "Wrong number")}
      {rated && <span>Thanks, noted.</span>}
    </div>
  );
}

/** A message for the person to check, copy and send themselves. */
function Draft({ text }: { text: string }) {
  const [note, setNote] = useState("");
  const copy = () => navigator.clipboard.writeText(text).then(() => setNote("Copied."), () => setNote("Couldn't copy. Select the text instead."));
  return (
    <div className="my-3 rounded border border-gray-200 bg-gray-50 p-3">
      <p className="text-sm leading-relaxed whitespace-pre-wrap">{text}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-gray-600">
        <button type="button" onClick={copy} className="btn btn-sm hover:cursor-pointer">Copy draft</button>
        <span role="status">{note || "Not sent. Check it before you send it."}</span>
      </div>
    </div>
  );
}

/** One suggested change. Nothing is saved until Confirm. */
function ChangeCard({ change, onDone }: { change: Change; onDone: (c: Partial<Change>) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try { await job(); } catch { setError("Couldn't reach the portal. Try again."); }
    setBusy(false);
  };
  const confirm = () => run(async () => {
    const r = await confirmChange(change.id);
    if ("error" in r) setError(r.error);
    else onDone({ state: "saved", link: r.link });
  });
  const dismiss = () => run(async () => { await dismissChange(change.id); onDone({ state: "dismissed" }); });
  return (
    <div className="mt-3 rounded border border-brand-500 p-3 text-sm">
      <p className="font-medium">{change.link ? <Link href={change.link} className="underline">{change.title}</Link> : change.title}</p>
      <ul className="mt-1 space-y-0.5 text-gray-600">{change.lines.map((l, i) => <li key={i} className="whitespace-pre-wrap">{l}</li>)}</ul>
      {change.state ? (
        <p className="mt-2 text-gray-600" role="status">{change.state === "saved" ? "Saved." : "Dismissed. Nothing changed."}</p>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" onClick={confirm} disabled={busy} className="btn btn-sm btn-accent hover:cursor-pointer">Confirm</button>
          <button type="button" onClick={dismiss} disabled={busy} className="btn btn-sm hover:cursor-pointer">Dismiss</button>
          <span className="text-xs text-gray-500">Not saved yet</span>
        </div>
      )}
      {error && <p className="mt-2 text-red-600" role="alert">{error}</p>}
    </div>
  );
}

/** An earlier turn as the assistant should remember it, including what happened to its cards. */
const remembered = ({ role, content, changes = [] }: Turn) => ({
  role,
  content: [content, ...changes.map((c) => `[Card "${c.title}" (${c.lines.join("; ")}): ${c.state === "saved" ? "confirmed and saved" : c.state === "dismissed" ? "dismissed, not saved" : "still waiting for Confirm"}]`)].join("\n").slice(0, 8000),
});

/** `initial` fills the question box from a link; the person still presses Ask. */
export function Chat({ initial = "" }: { initial?: string }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState(initial);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("Looking it up…");
  const end = useRef<HTMLDivElement>(null);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || pending) return;
    const history = turns.filter((t) => !t.failed && t.content).slice(-10).map(remembered);
    setTurns((t) => [...t, { role: "user", content: q }, { role: "assistant", content: "" }]);
    setInput("");
    setPending(true);
    setStatus("Looking it up…");
    // The answer arrives as lines of JSON: { delta } / { reset } while it's written, then the final reply.
    const show = (reply: Turn) => setTurns((t) => [...t.slice(0, -1), reply]);
    let text = "";
    let final: Turn = { role: "assistant", content: "The answer was cut off. Try again.", failed: true };
    try {
      const res = await fetch("/ai/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: q, history }) });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        final = { role: "assistant", content: data.error ?? "Something went wrong.", failed: true };
      } else {
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buf = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += value;
          const lines = buf.split("\n");
          buf = lines.pop()!;
          for (const line of lines.filter(Boolean)) {
            const e = JSON.parse(line);
            if ("delta" in e) show({ role: "assistant", content: (text += e.delta) });
            else if ("reset" in e) show({ role: "assistant", content: (text = "") });
            else if ("status" in e) setStatus(e.status);
            else final = e.answer ? { role: "assistant", content: e.answer, runId: e.runId, changes: e.changes } : { role: "assistant", content: e.unavailable ?? "Something went wrong.", failed: true };
          }
        }
      }
    } catch {
      final = { role: "assistant", content: "Couldn't reach the portal. Check your connection and try again.", failed: true };
    }
    show(final);
    setPending(false);
    setTimeout(() => end.current?.scrollIntoView({ behavior: "smooth" }), 50);
  }

  const patchChange = (id: number, patch: Partial<Change>) =>
    setTurns((all) => all.map((t) => (t.changes?.some((c) => c.id === id) ? { ...t, changes: t.changes.map((c) => (c.id === id ? { ...c, ...patch } : c)) } : t)));

  return (
    <div className="space-y-4">
      {!turns.length && (
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((e) => <button key={e} type="button" onClick={() => ask(e)} className="btn btn-sm hover:cursor-pointer">{e}</button>)}
        </div>
      )}
      {turns.filter((t) => t.role === "user" || t.content).map((t, i) =>
        t.role === "user" ? (
          <div key={i} className="ml-auto w-fit max-w-[85%] rounded-lg bg-char px-3 py-2 text-sm whitespace-pre-wrap text-paper">{t.content}</div>
        ) : (
          <div key={i} className={`card ${t.failed ? "text-gray-600" : ""}`}>
            {splitDrafts(t.content).map((p, j) => (p.draft ? <Draft key={j} text={p.text} /> : <Answer key={j} text={p.text} />))}
            {t.changes?.map((c) => <ChangeCard key={c.id} change={c} onDone={(patch) => patchChange(c.id, patch)} />)}
            {t.runId && <Feedback runId={t.runId} />}
          </div>
        ),
      )}
      {pending && !turns[turns.length - 1]?.content && <div className="card text-sm text-gray-500" role="status">{status}</div>}
      <div ref={end} />
      <form onSubmit={(e) => { e.preventDefault(); void ask(input); }} className="flex gap-2">
        <label htmlFor="ask" className="sr-only">Your question. Enter sends, Shift and Enter starts a new line.</label>
        <textarea
          id="ask" className="input flex-1 resize-y" rows={2} value={input} onChange={(e) => setInput(e.target.value)} maxLength={8000}
          placeholder="Ask a question, or say what to change or write" autoComplete="off"
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(input); } }}
        />
        <button type="submit" className="btn btn-accent hover:cursor-pointer" disabled={pending || !input.trim()}>Ask</button>
      </form>
      {turns.length > 0 && (
        <button type="button" onClick={() => setTurns([])} className="text-xs text-gray-500 underline hover:cursor-pointer">Start a new chat</button>
      )}
    </div>
  );
}
