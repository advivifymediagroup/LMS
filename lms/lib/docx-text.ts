// Plain text from a Word (.docx) file: Teams and Google Meet transcripts download as .docx.
import { openZip, unescapeXml } from "./zip.ts";

/** The document's text, one line per paragraph, or null if this isn't a readable .docx. */
export function docxText(buf: Buffer): string | null {
  const xml = openZip(buf)?.("word/document.xml");
  return xml == null ? null : xmlText(xml);
}

function xmlText(xml: string) {
  return unescapeXml(xml
    .replace(/<w:tab\/>/g, "\t")
    .replace(/<w:br[^>]*\/>|<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, ""))
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
