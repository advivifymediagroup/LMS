// Reads files out of a .zip (.docx and .xlsx are zips) with Node's zlib, so no extra package.
import { inflateRawSync } from "node:zlib";

const MAX_FILE = 30 * 1024 * 1024; // refuses zip bombs

/** The named files inside a zip as text, read only when asked for; null if this isn't a readable zip. */
export function openZip(buf: Buffer): ((name: string) => string | null) | null {
  // End of central directory: last 22+ bytes, signature 0x06054b50.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return null;
  const entries = new Map<string, { method: number; size: number; full: number; local: number }>();
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && p + 46 <= buf.length && buf.readUInt32LE(p) === 0x02014b50; n++) {
    const nameLen = buf.readUInt16LE(p + 28);
    entries.set(buf.toString("utf8", p + 46, p + 46 + nameLen), {
      method: buf.readUInt16LE(p + 10), size: buf.readUInt32LE(p + 20), full: buf.readUInt32LE(p + 24), local: buf.readUInt32LE(p + 42),
    });
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return (name) => {
    const e = entries.get(name);
    if (!e || e.full > MAX_FILE || e.local + 30 > buf.length || buf.readUInt32LE(e.local) !== 0x04034b50) return null;
    const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
    const data = buf.subarray(start, start + e.size);
    try {
      return (e.method === 0 ? data : e.method === 8 ? inflateRawSync(data, { maxOutputLength: MAX_FILE }) : null)?.toString("utf8") ?? null;
    } catch {
      return null;
    }
  };
}

/** XML entities to plain characters. */
export const unescapeXml = (s: string) =>
  s.replace(/&#(x?)([0-9a-f]+);/gi, (_, x, n) => { const c = parseInt(n, x ? 16 : 10); return c <= 0x10ffff ? String.fromCodePoint(c) : ""; })
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
