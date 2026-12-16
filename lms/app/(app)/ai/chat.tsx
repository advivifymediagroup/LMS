"use client";

import Link from "next/link";
import { Fragment, useRef, useState } from "react";
import { rateAnswer } from "./actions";

type Turn = { role: "user" | "assistant"; content: string; runId?: number; failed?: boolean };
type Rating = "UP" | "DOWN" | "WRONG_NUMBER";

const EXAMPLES = ["What tasks do I have open?", "What is my team working on this week?", "Which publisher payouts are due?", "What was the margin by client last month?"];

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

export function Chat() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("Looking it up…");
  const end = useRef<HTMLDivElement>(null);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || pending) return;
    const history = turns.filter((t) => !t.failed && t.content).slice(-10).map(({ role, content }) => ({ role, content }));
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
            else final = e.answer ? { role: "assistant", content: e.answer, runId: e.runId } : { role: "assistant", content: e.unavailable ?? "Something went wrong.", failed: true };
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

  return (
    <div className="space-y-4">
      {!turns.length && (
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((e) => <button key={e} type="button" onClick={() => ask(e)} className="btn btn-sm hover:cursor-pointer">{e}</button>)}
        </div>
      )}
      {turns.filter((t) => t.role === "user" || t.content).map((t, i) =>
        t.role === "user" ? (
          <div key={i} className="ml-auto w-fit max-w-[85%] rounded-lg bg-char px-3 py-2 text-sm text-paper">{t.content}</div>
        ) : (
          <div key={i} className={`card ${t.failed ? "text-gray-600" : ""}`}>
            <Answer text={t.content} />
            {t.runId && <Feedback runId={t.runId} />}
          </div>
        ),
      )}
      {pending && !turns[turns.length - 1]?.content && <div className="card text-sm text-gray-500" role="status">{status}</div>}
      <div ref={end} />
      <form onSubmit={(e) => { e.preventDefault(); void ask(input); }} className="flex gap-2">
        <label htmlFor="ask" className="sr-only">Your question</label>
        <input id="ask" className="input flex-1" value={input} onChange={(e) => setInput(e.target.value)} maxLength={2000} placeholder="Ask a question" autoComplete="off" />
        <button type="submit" className="btn btn-accent hover:cursor-pointer" disabled={pending || !input.trim()}>Ask</button>
      </form>
      {turns.length > 0 && (
        <button type="button" onClick={() => setTurns([])} className="text-xs text-gray-500 underline hover:cursor-pointer">Start a new chat</button>
      )}
    </div>
  );
}
