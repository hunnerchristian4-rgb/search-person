#!/usr/bin/env node
/**
 * pdf-report.js — minimal zero-dependency PDF writer.
 * Reads plain-text report on stdin, writes PDF bytes to stdout.
 * Helvetica, word-wrapped, paginated. URLs printed as plain text.
 */
"use strict";
let buf = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (buf += d));
process.stdin.on("end", () => {
  const W = 612, H = 792, M = 54, FS = 10, LH = 14;
  const maxChars = 88;
  const lines = [];
  for (const raw of buf.replace(/\r/g, "").split("\n")) {
    let line = raw.replace(/[^\x20-\x7E]/g, (c) =>
      c === "—" || c === "–" ? "-" : c === "“" || c === "”" ? '"' : c === "‘" || c === "’" ? "'" : "?");
    if (line.length <= maxChars) { lines.push(line); continue; }
    while (line.length > maxChars) {
      let cut = line.lastIndexOf(" ", maxChars);
      if (cut < 20) cut = maxChars;
      lines.push(line.slice(0, cut));
      line = "    " + line.slice(cut).trimStart();
    }
    lines.push(line);
  }
  const perPage = Math.floor((H - 2 * M) / LH);
  const pages = [];
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));
  if (!pages.length) pages.push([]);
  const esc = (s) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const objects = [];
  const add = (body) => { objects.push(body); return objects.length; };
  // 1 catalog, 2 pages, 3 font; page/content pairs after
  const pageIds = pages.map((_, i) => 4 + i * 2);
  add(`<< /Type /Catalog /Pages 2 0 R >>`);
  add(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`);
  add(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`);
  pages.forEach((pageLines, i) => {
    const contentId = pageIds[i] + 1;
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${contentId} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    let stream = `BT /F1 ${FS} Tf ${LH} TL ${M} ${H - M} Td\n`;
    pageLines.forEach((l, n) => {
      stream += `${n ? "T* " : ""}(${esc(l)}) Tj\n`;
    });
    stream += "ET";
    add(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  });
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++)
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  process.stdout.write(Buffer.from(pdf, "latin1"));
});
