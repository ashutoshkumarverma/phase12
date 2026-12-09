/**
 * Legal Procurement PDF Generator (Phase 8).
 * - Preserves synchronous `buildLegalDocumentPdf` for lightweight reports (e.g., Phase 7 receiving report).
 * - Provides async `buildPhase8LegalPdf` powered by `pdf-lib` and `qrcode` for branded legal documents,
 *   multi-page device tables, QR verification codes, signature status boxes, and uploaded PDF template preservation.
 */

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';

export function sanitizeWinAnsiText(text: string): string {
  return String(text ?? '')
    .replace(/₹/g, 'INR ')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/•/g, '*')
    .replace(/…/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/\t/g, '  ')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function escapePdfText(text: string): string {
  const asciiSafe = sanitizeWinAnsiText(text);
  return asciiSafe.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function wrapLine(line: string, maxChars: number): string[] {
  const clean = sanitizeWinAnsiText(line);
  if (clean.length <= maxChars) return [clean];
  const words = clean.split(' ');
  const out: string[] = [];
  let current = '';
  for (const w of words) {
    if (w.length > maxChars) {
      if (current) {
        out.push(current);
        current = '';
      }
      for (let i = 0; i < w.length; i += maxChars) {
        out.push(w.slice(i, i + maxChars));
      }
      continue;
    }
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxChars) {
      current = `${current} ${w}`;
    } else {
      out.push(current);
      current = w;
    }
  }
  if (current) out.push(current);
  return out.length ? out : [''];
}

function wrapTextToWidth(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const clean = sanitizeWinAnsiText(text);
  if (!clean.trim()) return [''];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (font.widthOfTextAtSize(word, fontSize) <= maxWidth) {
        current = word;
      } else {
        // Hard-break extraordinarily long tokens (e.g. long legal identifiers or URLs)
        let chunk = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        current = chunk;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

export interface PdfDocumentInput {
  title: string;
  documentNumber: string;
  subtitle?: string;
  bodyLines: string[];
  footerNote?: string;
}

export function buildLegalDocumentPdf(input: PdfDocumentInput): Buffer {
  const wrappedBody: string[] = [];
  for (const raw of input.bodyLines) {
    if (!raw.trim()) {
      wrappedBody.push('');
      continue;
    }
    wrappedBody.push(...wrapLine(raw, 84));
  }

  const linesPerPage = 44;
  const pages: string[][] = [];
  for (let i = 0; i < wrappedBody.length; i += linesPerPage) {
    pages.push(wrappedBody.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push(['']);

  const objects: string[] = [];
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');

  const pageObjNums: number[] = [];
  const nextObjStart = 5;
  for (let p = 0; p < pages.length; p++) {
    pageObjNums.push(nextObjStart + p * 2);
  }
  objects.push(`<< /Type /Pages /Kids [${pageObjNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');

  for (let p = 0; p < pages.length; p++) {
    const pageObjNum = nextObjStart + p * 2;
    const contentObjNum = pageObjNum + 1;

    const cmds: string[] = [];
    cmds.push('0.07 0.14 0.25 rg');
    cmds.push('48 748 499 44 re f');
    cmds.push('1 1 1 rg');
    cmds.push('BT /F2 13 Tf 60 772 Td (' + escapePdfText(input.title) + ') Tj ET');
    cmds.push('0.82 0.87 0.94 rg');
    cmds.push(
      'BT /F1 9 Tf 60 757 Td (' +
        escapePdfText(`Doc Ref: ${input.documentNumber}${input.subtitle ? '  |  ' + input.subtitle : ''}`) +
        ') Tj ET'
    );

    cmds.push('0.12 0.15 0.20 rg');
    let y = 716;
    for (const line of pages[p]) {
      if (line.trim()) {
        cmds.push(`BT /F1 10 Tf 52 ${y} Td (${escapePdfText(line)}) Tj ET`);
      }
      y -= 14;
    }

    cmds.push('0.88 0.90 0.93 RG 1 w 48 56 m 547 56 l S');
    cmds.push('0.42 0.46 0.52 rg');
    const footer = input.footerNote
      ? `${input.footerNote}   |   Page ${p + 1} of ${pages.length}`
      : `ReCom Procurement Core Legal Record   |   Page ${p + 1} of ${pages.length}`;
    cmds.push(`BT /F1 8 Tf 52 40 Td (${escapePdfText(footer)}) Tj ET`);

    const streamStr = cmds.join('\n');
    const streamLen = Buffer.byteLength(streamStr, 'utf8');

    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjNum} 0 R >>`
    );
    objects.push(`<< /Length ${streamLen} >>\nstream\n${streamStr}\nendstream`);
  }

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 0; i < objects.length; i++) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'utf8');
}

export interface LegalPdfBranding {
  companyLegalName: string;
  brandSubtitle?: string;
  gstin?: string;
  cin?: string;
  registeredAddress?: string;
  supportEmail?: string;
  authorizedSignatoryLabel?: string;
}

export interface LegalPdfDeviceRow {
  index: number;
  brand: string;
  model: string;
  variant: string;
  imei1: string;
  imei2?: string | null;
  serialNumber?: string | null;
  condition: string;
  quantity?: number;
  amountFormatted?: string;
}

export interface LegalPdfSignatureRecord {
  signerRole: string;
  signerIdentityRef?: string | null;
  signatureMethod: string;
  signatureProvider?: string | null;
  signatureReference: string;
  consentVersion?: string | null;
  documentVersion?: number | null;
  documentHash?: string | null;
  signedAt: string;
}

export interface Phase8LegalPdfInput {
  branding: LegalPdfBranding;
  title: string;
  documentType: string;
  documentNumber: string;
  templateVersionLabel: string;
  effectiveDate?: string;
  status: string;
  isSample?: boolean;
  generatedAt: string;
  orderNumber?: string | null;
  purchaseNumber?: string | null;
  paymentReference?: string | null;
  checkpointName?: string | null;
  seller: {
    publicId: string;
    name: string;
    mobile: string;
    address: string;
    category?: string;
  };
  devices: LegalPdfDeviceRow[];
  renderedLegalBody: string;
  totalAmountFormatted?: string;
  amountInWords?: string;
  requiresSellerSignature?: boolean;
  requiresAdminSignature?: boolean;
  signatures: LegalPdfSignatureRecord[];
  contentHash: string;
  qrPayloadText?: string;
  verificationToken?: string | null;
  sourcePdfBuffer?: Buffer | null;
  fieldValuesMap?: Record<string, string>;
}

function drawQrCodeOnPage(page: PDFPage, payload: string, x: number, yBottom: number, sizePx: number) {
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
  const modules = qr.modules;
  const count = modules.size;
  const quiet = 1;
  const cellSize = sizePx / (count + quiet * 2);

  // White quiet-zone background
  page.drawRectangle({
    x,
    y: yBottom,
    width: sizePx,
    height: sizePx,
    color: rgb(1, 1, 1),
    borderColor: rgb(0.82, 0.85, 0.9),
    borderWidth: 0.75,
  });

  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (modules.get(row, col)) {
        page.drawRectangle({
          x: x + (col + quiet) * cellSize,
          y: yBottom + sizePx - (row + quiet + 1) * cellSize,
          width: cellSize + 0.05,
          height: cellSize + 0.05,
          color: rgb(0.06, 0.09, 0.16),
        });
      }
    }
  }
}

export async function buildPhase8LegalPdf(input: Phase8LegalPdfInput): Promise<Buffer> {
  const pdfDoc = input.sourcePdfBuffer
    ? await PDFDocument.load(input.sourcePdfBuffer, { ignoreEncryption: true })
    : await PDFDocument.create();

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  const PAGE_W = 595.28;
  const PAGE_H = 841.89;
  const MARGIN_X = 40;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;
  const BOTTOM_SAFE_Y = 58;

  const NAVY = rgb(0.06, 0.11, 0.22);
  const SLATE_DARK = rgb(0.11, 0.16, 0.24);
  const SLATE_MUTED = rgb(0.39, 0.45, 0.54);
  const BORDER = rgb(0.84, 0.87, 0.92);
  const BG_LIGHT = rgb(0.96, 0.97, 0.99);
  const GREEN = rgb(0.08, 0.5, 0.24);
  const AMBER = rgb(0.71, 0.36, 0.04);

  // If client provided an uploaded PDF template, populate matching AcroForm fields & stamp header badge on page 1
  const hasSourcePdf = Boolean(input.sourcePdfBuffer && pdfDoc.getPageCount() > 0);
  if (hasSourcePdf) {
    try {
      const form = pdfDoc.getForm();
      const fields = form.getFields();
      const values = input.fieldValuesMap || {};
      for (const field of fields) {
        const name = field.getName();
        const matchVal =
          values[name] ??
          values[name.toLowerCase()] ??
          values[name.replace(/[{}]/g, '').trim()];
        if (matchVal !== undefined) {
          try {
            form.getTextField(name).setText(sanitizeWinAnsiText(matchVal));
          } catch {
            // Non-text form widget (checkbox/radio/etc.) - skip safely
          }
        }
      }
      if (fields.length > 0) {
        form.flatten();
      }
    } catch {
      // Uploaded PDF without interactive form fields — still preserve template pages and append schedule/verification annexure
    }

    const firstPage = pdfDoc.getPage(0);
    const { width, height } = firstPage.getSize();
    firstPage.drawRectangle({
      x: 18,
      y: height - 24,
      width: width - 36,
      height: 16,
      color: rgb(0.96, 0.97, 0.99),
      borderColor: BORDER,
      borderWidth: 0.5,
    });
    firstPage.drawText(
      sanitizeWinAnsiText(
        `Doc Ref: ${input.documentNumber} | Order: ${input.orderNumber || 'N/A'} | Status: ${input.status} | Hash: ${input.contentHash.slice(0, 12)}`
      ),
      { x: 24, y: height - 19, size: 7.5, font: fontMono, color: SLATE_DARK }
    );
  }

  let page!: PDFPage;
  let y = PAGE_H - 40;

  const drawHeader = (isContinuation: boolean) => {
    page = pdfDoc.addPage([PAGE_W, PAGE_H]);
    if (!isContinuation) {
      page.drawRectangle({
        x: MARGIN_X,
        y: PAGE_H - 94,
        width: CONTENT_W,
        height: 62,
        color: NAVY,
      });

      page.drawText(sanitizeWinAnsiText(input.branding.companyLegalName), {
        x: MARGIN_X + 14,
        y: PAGE_H - 52,
        size: 12.5,
        font: fontBold,
        color: rgb(1, 1, 1),
      });

      const subInfo = [
        input.branding.brandSubtitle,
        input.branding.gstin ? `GSTIN: ${input.branding.gstin}` : null,
        input.branding.cin ? `CIN: ${input.branding.cin}` : null,
      ]
        .filter(Boolean)
        .join('  |  ');
      page.drawText(sanitizeWinAnsiText(subInfo), {
        x: MARGIN_X + 14,
        y: PAGE_H - 66,
        size: 7.8,
        font: fontRegular,
        color: rgb(0.82, 0.87, 0.95),
      });

      if (input.branding.registeredAddress) {
        page.drawText(sanitizeWinAnsiText(input.branding.registeredAddress).slice(0, 95), {
          x: MARGIN_X + 14,
          y: PAGE_H - 79,
          size: 7.2,
          font: fontRegular,
          color: rgb(0.75, 0.81, 0.9),
        });
      }

      // Status / Sample pill on top-right
      const statusLabel = input.isSample ? `SAMPLE PREVIEW (${input.status})` : input.status;
      const badgeColor =
        input.status === 'SIGNED'
          ? rgb(0.1, 0.45, 0.25)
          : input.status === 'VOID'
          ? rgb(0.65, 0.14, 0.14)
          : rgb(0.18, 0.28, 0.46);
      const badgeW = Math.max(92, fontBold.widthOfTextAtSize(sanitizeWinAnsiText(statusLabel), 7.5) + 16);
      page.drawRectangle({
        x: PAGE_W - MARGIN_X - badgeW - 12,
        y: PAGE_H - 56,
        width: badgeW,
        height: 16,
        color: badgeColor,
      });
      page.drawText(sanitizeWinAnsiText(statusLabel), {
        x: PAGE_W - MARGIN_X - badgeW - 4,
        y: PAGE_H - 51,
        size: 7.5,
        font: fontBold,
        color: rgb(1, 1, 1),
      });

      // Document Title & Metadata Strip
      y = PAGE_H - 114;
      page.drawText(sanitizeWinAnsiText(hasSourcePdf ? `${input.title} — Verification & Device Annexure` : input.title), {
        x: MARGIN_X,
        y,
        size: 13.5,
        font: fontBold,
        color: NAVY,
      });
      y -= 15;
      page.drawText(
        sanitizeWinAnsiText(
          `Doc No: ${input.documentNumber}  |  Type: ${input.documentType}  |  Template ${input.templateVersionLabel}${input.effectiveDate ? ` (Eff. ${input.effectiveDate})` : ''}  |  Issued: ${input.generatedAt}`
        ),
        { x: MARGIN_X, y, size: 8, font: fontMono, color: SLATE_MUTED }
      );
      y -= 10;
      page.drawLine({
        start: { x: MARGIN_X, y },
        end: { x: PAGE_W - MARGIN_X, y },
        thickness: 1,
        color: BORDER,
      });
      y -= 14;
    } else {
      page.drawText(
        sanitizeWinAnsiText(`${input.title} — ${input.documentNumber} (Continued)`),
        { x: MARGIN_X, y: PAGE_H - 36, size: 9, font: fontBold, color: SLATE_MUTED }
      );
      page.drawLine({
        start: { x: MARGIN_X, y: PAGE_H - 42 },
        end: { x: PAGE_W - MARGIN_X, y: PAGE_H - 42 },
        thickness: 0.75,
        color: BORDER,
      });
      y = PAGE_H - 58;
    }
  };

  const ensureSpace = (neededHeight: number) => {
    if (y - neededHeight < BOTTOM_SAFE_Y) {
      drawHeader(true);
    }
  };

  drawHeader(false);

  // 1. Seller & Transaction Box (with dynamic wrapping for long names & addresses)
  const sellerNameLines = wrapTextToWidth(
    `${input.seller.name} (${input.seller.publicId}${input.seller.category ? ` · ${input.seller.category}` : ''})`,
    fontBold,
    9,
    250
  );
  const sellerAddrLines = wrapTextToWidth(
    `${input.seller.address || 'Address on file'} | Tel: ${input.seller.mobile}`,
    fontRegular,
    8,
    250
  );
  const refLines = [
    `Order Ref: ${input.orderNumber || 'N/A'}`,
    `Purchase Ref: ${input.purchaseNumber || 'N/A'}`,
    `Payment Ref: ${input.paymentReference || 'N/A'}`,
    `Checkpoint: ${input.checkpointName || 'N/A'}`,
  ];
  const wrappedRefLines = refLines.flatMap((rl) => wrapTextToWidth(rl, fontMono, 8, 225));
  const boxRows = Math.max(sellerNameLines.length + sellerAddrLines.length + 1, wrappedRefLines.length + 1);
  const boxHeight = Math.max(58, boxRows * 11 + 14);
  ensureSpace(boxHeight + 10);

  page.drawRectangle({
    x: MARGIN_X,
    y: y - boxHeight,
    width: CONTENT_W,
    height: boxHeight,
    color: BG_LIGHT,
    borderColor: BORDER,
    borderWidth: 0.75,
  });

  let leftY = y - 13;
  page.drawText('SELLER / CONSIGNOR DETAILS', {
    x: MARGIN_X + 10,
    y: leftY,
    size: 7.2,
    font: fontBold,
    color: SLATE_MUTED,
  });
  leftY -= 11;
  for (const line of sellerNameLines) {
    page.drawText(line, { x: MARGIN_X + 10, y: leftY, size: 9, font: fontBold, color: SLATE_DARK });
    leftY -= 11;
  }
  for (const line of sellerAddrLines) {
    page.drawText(line, { x: MARGIN_X + 10, y: leftY, size: 8, font: fontRegular, color: SLATE_DARK });
    leftY -= 10;
  }

  let rightY = y - 13;
  const colRightX = MARGIN_X + 275;
  page.drawText('TRANSACTION REFERENCES', {
    x: colRightX,
    y: rightY,
    size: 7.2,
    font: fontBold,
    color: SLATE_MUTED,
  });
  rightY -= 11;
  for (const w of wrappedRefLines) {
    page.drawText(w, { x: colRightX, y: rightY, size: 8, font: fontMono, color: SLATE_DARK });
    rightY -= 10.5;
  }

  y -= boxHeight + 14;

  // 2. Preserved Client Legal Text Body (for TEXT / DOCX templates, or concise summary if PDF template attached)
  if (!hasSourcePdf && input.renderedLegalBody.trim().length > 0) {
    ensureSpace(24);
    page.drawText('LEGAL TERMS, DECLARATIONS & PARTICULARS', {
      x: MARGIN_X,
      y,
      size: 8.5,
      font: fontBold,
      color: NAVY,
    });
    y -= 12;

    const rawParagraphs = input.renderedLegalBody.split(/\r?\n/);
    for (const para of rawParagraphs) {
      if (!para.trim()) {
        y -= 6;
        continue;
      }
      const wrapped = wrapTextToWidth(para, fontRegular, 9, CONTENT_W - 4);
      for (const wLine of wrapped) {
        ensureSpace(13);
        page.drawText(wLine, {
          x: MARGIN_X + 2,
          y,
          size: 9,
          font: fontRegular,
          color: SLATE_DARK,
        });
        y -= 12;
      }
    }
    y -= 8;
  }

  // 3. Multi-Device Schedule Table (automatically paginates and repeats headers)
  if (input.devices.length > 0) {
    const drawTableHeader = () => {
      ensureSpace(34);
      page.drawText(`DEVICE SCHEDULE (${input.devices.length} UNIT${input.devices.length === 1 ? '' : 'S'})`, {
        x: MARGIN_X,
        y,
        size: 8.5,
        font: fontBold,
        color: NAVY,
      });
      y -= 12;
      page.drawRectangle({
        x: MARGIN_X,
        y: y - 16,
        width: CONTENT_W,
        height: 18,
        color: NAVY,
      });
      const cols = [
        { label: '#', x: MARGIN_X + 6 },
        { label: 'Device & Variant', x: MARGIN_X + 28 },
        { label: 'IMEI 1 / IMEI 2', x: MARGIN_X + 195 },
        { label: 'Serial / Cond', x: MARGIN_X + 325 },
        { label: 'Amount (INR)', x: MARGIN_X + 435 },
      ];
      for (const c of cols) {
        page.drawText(c.label, { x: c.x, y: y - 11, size: 7.5, font: fontBold, color: rgb(1, 1, 1) });
      }
      y -= 18;
    };

    drawTableHeader();

    for (const dev of input.devices) {
      const modelLines = wrapTextToWidth(`${dev.brand} ${dev.model} (${dev.variant})`, fontRegular, 8, 160);
      const imeiText = dev.imei2 ? `${dev.imei1}\n${dev.imei2}` : dev.imei1;
      const imeiLines = imeiText.split('\n');
      const condLines = wrapTextToWidth(`${dev.serialNumber || 'N/A'} | ${dev.condition}`, fontRegular, 7.5, 102);
      const rowLines = Math.max(modelLines.length, imeiLines.length, condLines.length, 1);
      const rowH = rowLines * 10 + 8;

      if (y - rowH < BOTTOM_SAFE_Y) {
        drawHeader(true);
        drawTableHeader();
      }

      if (dev.index % 2 === 0) {
        page.drawRectangle({
          x: MARGIN_X,
          y: y - rowH,
          width: CONTENT_W,
          height: rowH,
          color: BG_LIGHT,
        });
      }
      page.drawLine({
        start: { x: MARGIN_X, y: y - rowH },
        end: { x: PAGE_W - MARGIN_X, y: y - rowH },
        thickness: 0.5,
        color: BORDER,
      });

      page.drawText(String(dev.index), { x: MARGIN_X + 6, y: y - 11, size: 8, font: fontMono, color: SLATE_DARK });
      modelLines.forEach((l, idx) => {
        page.drawText(l, { x: MARGIN_X + 28, y: y - 11 - idx * 9.5, size: 8, font: fontRegular, color: SLATE_DARK });
      });
      imeiLines.forEach((l, idx) => {
        page.drawText(sanitizeWinAnsiText(l), { x: MARGIN_X + 195, y: y - 11 - idx * 9.5, size: 7.8, font: fontMono, color: SLATE_DARK });
      });
      condLines.forEach((l, idx) => {
        page.drawText(l, { x: MARGIN_X + 325, y: y - 11 - idx * 9.5, size: 7.5, font: fontRegular, color: SLATE_MUTED });
      });
      if (dev.amountFormatted) {
        page.drawText(sanitizeWinAnsiText(dev.amountFormatted), {
          x: MARGIN_X + 435,
          y: y - 11,
          size: 8,
          font: fontMono,
          color: SLATE_DARK,
        });
      }
      y -= rowH;
    }
    y -= 10;
  }

  // 4. Financial Consideration & Amount in Words Summary
  if (input.totalAmountFormatted || input.amountInWords) {
    const wordsLines = wrapTextToWidth(`Amount in Words: ${input.amountInWords || 'N/A'}`, fontRegular, 8.5, CONTENT_W - 20);
    const finH = 26 + wordsLines.length * 10;
    ensureSpace(finH + 8);

    page.drawRectangle({
      x: MARGIN_X,
      y: y - finH,
      width: CONTENT_W,
      height: finH,
      color: BG_LIGHT,
      borderColor: BORDER,
      borderWidth: 0.75,
    });
    page.drawText(
      sanitizeWinAnsiText(`Total Consideration / Net Payable: ${input.totalAmountFormatted || 'As per schedule'}`),
      { x: MARGIN_X + 10, y: y - 14, size: 9.5, font: fontBold, color: NAVY }
    );
    wordsLines.forEach((wl, idx) => {
      page.drawText(wl, { x: MARGIN_X + 10, y: y - 27 - idx * 10, size: 8.5, font: fontRegular, color: SLATE_DARK });
    });
    y -= finH + 14;
  }

  // 5. Electronic Signatures, Consent Audit Trail & QR Verification Block
  const sigBlockEstHeight = Math.max(106, 46 + Math.max(1, input.signatures.length) * 32);
  ensureSpace(sigBlockEstHeight + 10);

  page.drawText('EXECUTION SIGNATURES & CRYPTOGRAPHIC VERIFICATION', {
    x: MARGIN_X,
    y,
    size: 8.5,
    font: fontBold,
    color: NAVY,
  });
  y -= 10;

  const qrSize = 72;
  const sigBoxW = CONTENT_W - qrSize - 14;
  const sigBoxH = Math.max(82, 26 + Math.max(1, input.signatures.length) * 30);

  page.drawRectangle({
    x: MARGIN_X,
    y: y - sigBoxH,
    width: sigBoxW,
    height: sigBoxH,
    borderColor: BORDER,
    borderWidth: 0.75,
  });

  if (input.signatures.length === 0) {
    page.drawText('STATUS: UNSIGNED / PENDING AUTHORIZED SIGNATURE', {
      x: MARGIN_X + 10,
      y: y - 16,
      size: 8.5,
      font: fontBold,
      color: AMBER,
    });
    page.drawText(
      'No electronic or physical signatures have been recorded for this document yet.',
      { x: MARGIN_X + 10, y: y - 29, size: 8, font: fontRegular, color: SLATE_MUTED }
    );
    page.drawLine({
      start: { x: MARGIN_X + 10, y: y - 62 },
      end: { x: MARGIN_X + 190, y: y - 62 },
      thickness: 0.75,
      color: BORDER,
    });
    page.drawText('Seller Signature / E-Sign Ref', {
      x: MARGIN_X + 10,
      y: y - 72,
      size: 7.5,
      font: fontRegular,
      color: SLATE_MUTED,
    });
    page.drawLine({
      start: { x: MARGIN_X + 215, y: y - 62 },
      end: { x: MARGIN_X + sigBoxW - 12, y: y - 62 },
      thickness: 0.75,
      color: BORDER,
    });
    page.drawText(sanitizeWinAnsiText(input.branding.authorizedSignatoryLabel || 'Authorized Signatory'), {
      x: MARGIN_X + 215,
      y: y - 72,
      size: 7.5,
      font: fontRegular,
      color: SLATE_MUTED,
    });
  } else {
    page.drawText(`EXECUTED SIGNATURES (${input.signatures.length})`, {
      x: MARGIN_X + 10,
      y: y - 14,
      size: 8,
      font: fontBold,
      color: GREEN,
    });
    let sigY = y - 28;
    for (const sig of input.signatures) {
      const line1 = `[${sig.signerRole}] ${sig.signerIdentityRef || 'Verified Signer'} | ${sig.signatureMethod} (${sig.signatureProvider || 'INTERNAL'})`;
      const line2 = `Ref: ${sig.signatureReference} | Consent v${sig.consentVersion || '1.0'} | Doc v${sig.documentVersion || 1} | ${sig.signedAt}`;
      page.drawText(sanitizeWinAnsiText(line1).slice(0, 88), {
        x: MARGIN_X + 10,
        y: sigY,
        size: 7.8,
        font: fontBold,
        color: SLATE_DARK,
      });
      page.drawText(sanitizeWinAnsiText(line2).slice(0, 92), {
        x: MARGIN_X + 10,
        y: sigY - 10,
        size: 7.2,
        font: fontMono,
        color: SLATE_MUTED,
      });
      sigY -= 26;
    }
  }

  // QR Verification Box on right side
  const qrPayload =
    input.qrPayloadText ||
    JSON.stringify({
      doc: input.documentNumber,
      type: input.documentType,
      hash: input.contentHash.slice(0, 16),
      token: input.verificationToken || undefined,
    });
  const qrX = PAGE_W - MARGIN_X - qrSize;
  const qrY = y - qrSize;
  drawQrCodeOnPage(page, qrPayload, qrX, qrY, qrSize);
  page.drawText('SCAN TO VERIFY', {
    x: qrX + 5,
    y: qrY - 9,
    size: 6.5,
    font: fontBold,
    color: SLATE_MUTED,
  });

  y -= sigBoxH + 10;

  // Stamp footer + page numbers across ALL pages (including uploaded PDF pages if merged)
  const totalPages = pdfDoc.getPageCount();
  for (let i = 0; i < totalPages; i++) {
    const p = pdfDoc.getPage(i);
    const { width } = p.getSize();
    p.drawLine({
      start: { x: 40, y: 42 },
      end: { x: width - 40, y: 42 },
      thickness: 0.5,
      color: BORDER,
    });
    const leftFooter = `${input.documentNumber}  |  SHA-256: ${input.contentHash.slice(0, 24)}...${input.isSample ? '  |  NON-BINDING SAMPLE' : ''}`;
    p.drawText(sanitizeWinAnsiText(leftFooter), {
      x: 40,
      y: 28,
      size: 7,
      font: fontMono,
      color: SLATE_MUTED,
    });
    const pageLabel = `Page ${i + 1} of ${totalPages}`;
    const labelW = fontRegular.widthOfTextAtSize(pageLabel, 7.5);
    p.drawText(pageLabel, {
      x: width - 40 - labelW,
      y: 28,
      size: 7.5,
      font: fontRegular,
      color: SLATE_MUTED,
    });
  }

  const saved = await pdfDoc.save();
  return Buffer.from(saved);
}
