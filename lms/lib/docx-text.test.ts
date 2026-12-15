import { test } from "node:test";
import assert from "node:assert/strict";
import { crc32, deflateRawSync } from "node:zlib";
import { docxText } from "./docx-text.ts";

/** Minimal one-file zip, stored (method 0) or deflated (8). */
function zip(name: string, content: string, method: 0 | 8) {
  const raw = Buffer.from(content), data = method ? deflateRawSync(raw) : raw, n = Buffer.from(name);
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(method, 8); local.writeUInt32LE(crc32(raw), 14);
  local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(method, 10); central.writeUInt32LE(crc32(raw), 16);
  central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(n.length, 28); central.writeUInt32LE(0, 42);
  const cdStart = 30 + n.length + data.length;
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + n.length, 12); end.writeUInt32LE(cdStart, 16);
  return Buffer.concat([local, n, data, central, n, end]);
}

const XML = '<w:document><w:body><w:p><w:r><w:t>Neha: 1,200 installs &amp; caps</w:t></w:r></w:p><w:p><w:r><w:t>Vikram:</w:t><w:tab/><w:t>Invoice by Friday</w:t></w:r></w:p></w:body></w:document>';

test("docx text from stored and deflated documents", () => {
  for (const m of [0, 8] as const) assert.equal(docxText(zip("word/document.xml", XML, m)), "Neha: 1,200 installs & caps\nVikram:\tInvoice by Friday");
});

test("non-docx input gives null", () => {
  assert.equal(docxText(Buffer.from("plain text, not a zip")), null);
  assert.equal(docxText(zip("other.xml", XML, 8)), null);
});
