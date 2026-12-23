// Cell values from an Excel (.xlsx) workbook. Formulas give their last saved result; formats are ignored.
import { openZip, unescapeXml } from "./zip.ts";

const MAX_ROWS = 20_000, MAX_COLS = 200;
const attr = (tag: string, name: string) => unescapeXml(tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? "");
const texts = (xml: string) => unescapeXml([...xml.replace(/<rPh[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(""));

export type Workbook = { tabs: string[]; rows: (tab: string) => string[][] };

/** The workbook's tab names, and each tab's rows (blank rows kept, so row n is index n - 1). Null if unreadable. */
export function openXlsx(buf: Buffer): Workbook | null {
  const read = openZip(buf);
  const book = read?.("xl/workbook.xml"), rels = read?.("xl/_rels/workbook.xml.rels");
  if (!read || !book || !rels) return null;
  const target = new Map([...rels.matchAll(/<Relationship\s[^>]*>/g)].map(([t]) => [attr(t, "Id"), attr(t, "Target")]));
  const paths = new Map([...book.matchAll(/<sheet\s[^>]*>/g)].map(([t]) => [attr(t, "name"), (target.get(attr(t, "r:id")) ?? "").replace(/^\/?(xl\/)?/, "xl/")]));
  let shared: string[] | null = null;
  return {
    tabs: [...paths.keys()],
    rows(tab) {
      shared ??= [...(read("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1]));
      const rows: string[][] = [];
      for (const [, open, body] of (read(paths.get(tab) ?? "") ?? "").matchAll(/<row(\s[^>]*[^>/]|)>([\s\S]*?)<\/row>/g)) {
        const at = Number(attr(open, "r") || rows.length + 1) - 1;
        if (!(at >= 0 && at < MAX_ROWS)) break;
        while (rows.length <= at) rows.push([]);
        for (const [, tag, inner = ""] of body.matchAll(/<c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const letters = attr(tag ?? "", "r").replace(/\d/g, "");
          const col = letters ? [...letters].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : rows[at].length;
          if (col >= MAX_COLS) continue;
          while (rows[at].length < col) rows[at].push("");
          const type = attr(tag ?? "", "t"), v = unescapeXml(inner.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/)?.[1] ?? "");
          rows[at][col] = type === "s" ? shared[Number(v)] ?? "" : type === "inlineStr" ? texts(inner) : type === "e" ? ""
            : type === "str" || type === "b" || v === "" ? v : String(Number(v)); // 0.65000000000000002 → 0.65
        }
      }
      return rows;
    },
  };
}
