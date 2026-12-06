import "server-only";
import PDFDocument from "pdfkit";
import type { Contract } from "@/db/schema";
import { parseFields, renderBlocks, signatureInfo, type Run } from "./contract-defs";

const NAVY = "#0b1f3a";
const INK = "#1f2328";
const MUTED = "#6b7280";
const ORANGE = "#ff791b";

/** Builds the agreement as a PDF: what gets attached to the email and downloaded. */
export function contractPdf(c: Contract): Promise<Buffer> {
  const fields = parseFields(c.fields);
  const blocks = renderBlocks(c.body, fields);
  const sig = signatureInfo(c, fields);
  const doc = new PDFDocument({ size: "LETTER", margins: { top: 64, bottom: 64, left: 66, right: 66 }, bufferPages: true, info: { Title: c.title, Author: "Mauro Web & AI" } });
  const chunks: Buffer[] = [];
  doc.on("data", (b: Buffer) => chunks.push(b));
  const done = new Promise<Buffer>((resolve) => doc.on("end", () => resolve(Buffer.concat(chunks))));
  const width = doc.page.width - 132;

  const writeRuns = (runs: Run[], size: number, color: string, opts: PDFKit.Mixins.TextOptions = {}, allBold = false) => {
    if (!runs.length) return;
    runs.forEach((r, i) => {
      doc
        .font(r.bold || allBold ? "Helvetica-Bold" : "Helvetica")
        .fontSize(size)
        .fillColor(r.missing ? "#b45309" : color)
        .text(r.text, { ...opts, continued: i < runs.length - 1, lineGap: 2.5 });
    });
  };

  for (const [bi, b] of blocks.entries()) {
    if (b.type === "h1") {
      writeRuns(b.runs, 22, NAVY, {}, true);
      doc.moveDown(0.15);
      doc.save().rect(66, doc.y, 36, 3).fill(ORANGE).restore();
      doc.moveDown(0.6);
    } else if (b.type === "h2") {
      // Keep the signing section's heading and intro on the same page as the signature lines.
      const leadsToSignatures = blocks.slice(bi + 1, bi + 3).some((x) => x.type === "signatures");
      if (doc.y > doc.page.height - (leadsToSignatures ? 360 : 140)) doc.addPage();
      doc.moveDown(0.6);
      writeRuns(b.runs, 13, NAVY, {}, true);
      doc.moveDown(0.35);
    } else if (b.type === "li") {
      const plain = b.runs.map((r) => r.text).join("");
      const h = doc.font("Helvetica").fontSize(10.5).heightOfString(plain, { width: width - 24, lineGap: 2.5 });
      if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage();
      const y = doc.y;
      doc.font("Helvetica").fontSize(10.5).fillColor(INK).text("•", 76, y, { lineBreak: false });
      doc.x = 90;
      writeRuns(b.runs, 10.5, INK, { width: width - 24 });
      doc.x = 66;
      doc.moveDown(0.25);
    } else if (b.type === "p") {
      const plain = b.runs.map((r) => r.text).join("");
      const h = doc.font("Helvetica").fontSize(10.5).heightOfString(plain, { width, lineGap: 2.5 });
      if (h < 60 && doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage();
      writeRuns(b.runs, 10.5, INK, { width, align: "left" });
      doc.moveDown(0.55);
    } else if (b.type === "signatures") {
      if (doc.y > doc.page.height - 230) doc.addPage();
      doc.moveDown(0.6);
      const top = doc.y;
      const colW = (width - 24) / 2;
      const col = (x: number, title: string, party: string, signed: string | null, name: string, titleLine: string, date: string | null) => {
        let y = top;
        doc.font("Helvetica-Bold").fontSize(10).fillColor(NAVY).text(title, x, y, { width: colW });
        y = doc.y + 2;
        doc.font("Helvetica").fontSize(10).fillColor(INK).text(party, x, y, { width: colW });
        y = doc.y + 22;
        const line = (label: string, value: string | null, italic = false) => {
          doc.font("Helvetica").fontSize(8).fillColor(MUTED).text(label.toUpperCase(), x, y, { width: colW });
          const vy = y + 11;
          if (value) doc.font(italic ? "Helvetica-Oblique" : "Helvetica").fontSize(italic ? 13 : 10).fillColor(INK).text(value, x, vy, { width: colW });
          doc.moveTo(x, vy + 16).lineTo(x + colW, vy + 16).lineWidth(0.6).strokeColor("#9ca3af").stroke();
          y = vy + 26;
        };
        line("Signature", signed, true);
        line("Name", name);
        line("Title", titleLine);
        line("Date signed", date);
        return y;
      };
      const y1 = col(66, "Provider", sig.providerName, sig.providerSigned, sig.providerSigner, "Founder", sig.providerDate);
      const y2 = col(66 + colW + 24, "Client", sig.clientBusiness, sig.clientSigned, sig.clientName, sig.clientTitle, sig.clientDate);
      doc.x = 66;
      doc.y = Math.max(y1, y2) + 4;
      if (c.status === "signed") {
        doc
          .font("Helvetica")
          .fontSize(8.5)
          .fillColor(MUTED)
          .text(`Client signed electronically${c.signedName ? ` as ${c.signedName}` : ""}${c.signedAt ? ` on ${c.signedAt.toLocaleDateString("en-US", { dateStyle: "long" })}` : ""}${c.sentTo ? `, replying from ${c.sentTo}` : ""}.`, { width });
      }
    }
  }

  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const y = doc.page.height - 40;
    doc.page.margins.bottom = 0;
    doc.font("Helvetica").fontSize(8).fillColor(MUTED);
    doc.text("Mauro Web & AI  ·  Website Service Agreement", 66, y, { width: width / 2, lineBreak: false });
    doc.text(`Page ${i + 1} of ${range.count}`, 66 + width / 2, y, { width: width / 2, align: "right", lineBreak: false });
  }
  doc.end();
  return done;
}

export function contractFileName(c: Contract) {
  const f = parseFields(c.fields);
  const who = (f.clientBusiness || c.title).replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-") || "Client";
  return `Mauro-Web-AI-Service-Agreement-${who}.pdf`;
}
