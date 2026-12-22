// No imports: node --test loads this file directly.

/** Splits an answer into normal text and message drafts (```draft … ```). An unclosed draft (still being written) runs to the end. */
export function splitDrafts(text: string): { draft: boolean; text: string }[] {
  return text
    .split(/(```draft[^\n]*\n[\s\S]*?(?:\n```|$))/)
    .map((p) => (p.startsWith("```draft") ? { draft: true, text: p.replace(/^```draft[^\n]*\n/, "").replace(/\n```$/, "").trim() } : { draft: false, text: p.trim() }))
    .filter((p) => p.text);
}
