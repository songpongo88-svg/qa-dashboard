import { appealStatusLabel } from "./workflowStatusLabels";
import { formatPdfDate, formatPdfDateOrTime, formatPdfDateTime } from "./lib/pdfDates";
﻿import { jsPDF } from "jspdf";
import { registerTHSarabunNew } from "./THSarabunNew-jsPDF";
import { isTestCaseEvaluation } from "./lib/evaluationScope";
import { parseRichTextRuns, richTextImages, richTextToPlainText, sanitizeRichTextHtml, type RichTextRun } from "./richText";
import { paintPdfEvidenceWatermark } from "./evidenceWatermark";
import type { AppealAction } from "./appealActionHistory";
import { appealActionTopicPdfHtml, appealActionPdfEvidence } from "./appealActionPdfHtml";
import { caseIssueTagsPdfHtml } from "./caseIssueTagsPdf";
import { appealEvidenceDisplayName, appealEvidenceStartIndex } from "./appealEvidenceNaming";

type PdfVariant = "original" | "appeal";

type GenerateOfficialCaseDetailPdfInput = {
  caseItem: any;
  currentUser?: any;
  pdfVariant?: PdfVariant;
};

type GeneratedOfficialPdf = {
  blob: Blob;
  fileName: string;
  title: string;
  fileSuffix: string;
};

const PURPLE: [number, number, number] = [112, 48, 160];
const DARK_PURPLE: [number, number, number] = [86, 24, 137];
const LIGHT_PURPLE: [number, number, number] = [204, 192, 218];
const WHITE: [number, number, number] = [255, 255, 255];
const BLACK: [number, number, number] = [0, 0, 0];
const GRID: [number, number, number] = [185, 185, 185];
const SCORE_GREY: [number, number, number] = [244, 245, 247];
const GREEN: [number, number, number] = [226, 246, 234];
const YELLOW: [number, number, number] = [255, 242, 204];
const RED: [number, number, number] = [252, 226, 226];
const BODY_TEXT_SIZE = 6.45;
const BODY_LINE_SPACING = 0.5;
const SMALL_BODY_TEXT_SIZE = 5.95;
const TOPIC_BODY_LINE_SPACING = 0.43;
const TOPIC_ROW_PAD_Y = 3.8;
const CASE_DESCRIPTION_TEXT_SIZE = 6.2;
const CASE_DESCRIPTION_LINE_SPACING = 0.44;
const TEXT_INNER_PAD_X = 1.2;
const TEXT_WRAP_SAFETY = 0.8;

type TextOptions = {
  bold?: boolean;
  size?: number;
  color?: [number, number, number];
  align?: "left" | "center" | "right";
  valign?: "top" | "middle" | "auto";
  maxLines?: number;
  leading?: number;
  link?: string;
};

function safeText(value: unknown, fallback = "-") {
  const text = richTextToPlainText(value).replace(/\s+/g, " ").trim();
  return text || fallback;
}

function caseIdForFileName(value: unknown) {
  // Preserve the entered ID (including Thai); replace only unsafe filename characters.
  return safeText(value, "case-detail")
    .replace(/[<>:"/\\|?*\u0000-\u001f\u007f]+/g, "_")
    .replace(/[. ]+$/g, "") || "case-detail";
}

function safeMultiline(value: unknown, fallback = "-") {
  const text = richTextToPlainText(value).replace(/\r\n/g, "\n").replace(/\r/g, "\n").trim();
  return text || fallback;
}

function formatDescriptionText(value: unknown, fallback = "-") {
  return safeMultiline(value, fallback)
    .replace(/[ \t]*\(([^()\n]*[A-Za-z][^()\n]*)\)/g, "\n($1)")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function formatCaseDescriptionText(value: unknown, fallback = "-") {
  return formatDescriptionText(value, fallback)
    .replace(/[ \t]*\n[ \t]*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function formatTopicBodyText(value: unknown, fallback = "-") {
  return safeMultiline(value, fallback)
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function num(value: unknown, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function scoreGrade(score: number) {
  if (score >= 90) return "A";
  if (score >= 80) return "B";
  if (score >= 70) return "C";
  if (score >= 60) return "D";
  return "F";
}

function statusByPct(pct: number) {
  if (pct >= 90) return "Excellent";
  if (pct >= 80) return "Good";
  if (pct >= 60) return "Fair";
  return "Need Improvement";
}

function pctFill(pct: number): [number, number, number] {
  if (pct >= 90) return GREEN;
  if (pct >= 60) return YELLOW;
  return RED;
}

function normalizePct(value: unknown, score: number, max: number) {
  const raw = num(value, max ? (score / max) * 100 : 0);
  if (raw > 0 && raw <= 1) return raw * 100;
  return raw;
}

function formatPct(pct: number) {
  return `${pct.toFixed(1)}%`;
}

function originalScore(caseItem: any) {
  if (typeof caseItem.previousScore === "number") return num(caseItem.previousScore);
  return Math.round((caseItem.topics || []).reduce((sum: number, topic: any) => sum + num(topic.score), 0) * 100) / 100;
}

function topicAppealReason(topic: any, revised: any, isRevised: boolean) {
  return safeMultiline(
    revised?.appealReason ||
      revised?.reason ||
      revised?.appealComment ||
      topic?.appealReason ||
      topic?.reason ||
      (isRevised ? "Revised" : "\u0e44\u0e21\u0e48\u0e2d\u0e38\u0e17\u0e18\u0e23\u0e13\u0e4c\u0e2b\u0e31\u0e27\u0e02\u0e49\u0e2d\u0e19\u0e35\u0e49"),
    "-"
  );
}

// Appeal images are stored in the submission event and uploaded as JPEG files.
// Embed the bytes in PDFs rather than printing short-lived download URLs.
async function loadAppealEvidenceJpeg(image: any): Promise<string> {
  const id = String(image?.id || "").trim();
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error("Invalid appeal evidence image ID");
  const response = await fetch("/api/google-drive-download?inline=1&id=" + encodeURIComponent(id), {
    credentials: "same-origin",
  });
  if (!response.ok) throw new Error(`Appeal evidence unavailable (HTTP ${response.status})`);
  const blob = await response.blob();
  if (!blob.size || blob.size > 5 * 1024 * 1024) throw new Error("Invalid appeal evidence image");
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read appeal evidence image"));
    reader.readAsDataURL(blob);
  });
}

export async function generateOfficialCaseDetailPdf({
  caseItem,
  currentUser,
  pdfVariant = "original",
}: GenerateOfficialCaseDetailPdfInput): Promise<GeneratedOfficialPdf> {
  void currentUser;
  const recoveryCopy = caseItem.pdfRecoveryCopy === true;

  const includeAppeal = pdfVariant === "appeal" && caseItem.reviewStatus === "Revised";
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  registerTHSarabunNew(doc as any);

  // Fetch only the unique durable image IDs used in the saved rich-text fields.
  const inlineImages = new Map<string, { dataUrl: string; width: number; height: number }>();
  const visitedImageSources = new WeakSet<object>();
  const collectInlineImages = (value: unknown) => {
    if (typeof value === "string" && /<img\b/i.test(value)) {
      richTextImages(value).forEach(image => { if (!inlineImages.has(image.url)) inlineImages.set(image.url, { dataUrl: "", width: image.width, height: image.height }); });
    } else if (value && typeof value === "object" && !visitedImageSources.has(value)) {
      visitedImageSources.add(value);
      Object.values(value).forEach(collectInlineImages);
    }
  };
  collectInlineImages(caseItem);
  await Promise.all([...inlineImages.entries()].map(async ([url, image]) => {
    const id = new URL(url, "https://qa.local").searchParams.get("id");
    try { image.dataUrl = await loadAppealEvidenceJpeg({ id }); }
    catch { if (!recoveryCopy) throw new Error("โหลดรูปใน Assessment Reason ไม่สำเร็จ กรุณาลองดาวน์โหลด PDF อีกครั้ง"); }
  }));

  type PdfImageRun = RichTextRun & { pdfImageWidth?: number; pdfImageHeight?: number };

  const setFont = (style: "normal" | "bold" | "italic" | "bolditalic" = "normal") => {
    try {
      doc.setFont("THSarabunNew", style);
    } catch {
      doc.setFont("helvetica", style);
    }
  };

  const createSegmenter = (granularity: "word" | "grapheme") => {
    try {
      return typeof Intl.Segmenter === "function"
        ? new Intl.Segmenter("th", { granularity })
        : null;
    } catch {
      return null;
    }
  };

  const wordSegmenter = createSegmenter("word");
  const graphemeSegmenter = createSegmenter("grapheme");

  const textWidth = (value: string) => doc.getTextWidth(value);

  const splitLongToken = (token: string, maxWidth: number) => {
    const graphemes = graphemeSegmenter
      ? Array.from(graphemeSegmenter.segment(token), (item) => item.segment)
      : Array.from(token);
    const chunks: string[] = [];
    let current = "";

    graphemes.forEach((grapheme) => {
      const candidate = `${current}${grapheme}`;
      if (current && textWidth(candidate) > maxWidth) {
        chunks.push(current);
        current = grapheme;
      } else {
        current = candidate;
      }
    });

    if (current) chunks.push(current);
    return chunks.length ? chunks : [token];
  };

  const wrapParagraph = (paragraph: string, maxWidth: number) => {
    if (!paragraph) return [""];
    const segments = wordSegmenter
      ? Array.from(wordSegmenter.segment(paragraph), (item) => item.segment)
      : paragraph.split(/(\s+)/).filter(Boolean);
    const lines: string[] = [];
    let current = "";

    const pushCurrent = () => {
      const clean = current.replace(/[ \t]+$/g, "");
      if (clean) lines.push(clean);
      current = "";
    };

    segments.forEach((segment) => {
      if (!segment) return;
      if (/^\s+$/.test(segment)) {
        if (current && !current.endsWith(" ")) current += " ";
        return;
      }

      const cleanSegment = segment.replace(/^[ \t]+/g, "");
      const candidate = `${current}${cleanSegment}`;
      if (!current || textWidth(candidate) <= maxWidth) {
        current = candidate;
        return;
      }

      pushCurrent();
      if (textWidth(cleanSegment) <= maxWidth) {
        current = cleanSegment;
        return;
      }

      const chunks = splitLongToken(cleanSegment, maxWidth);
      chunks.slice(0, -1).forEach((chunk) => lines.push(chunk));
      current = chunks[chunks.length - 1] || "";
    });

    pushCurrent();
    return lines.length ? lines : [""];
  };

  const wrapPdfText = (value: unknown, maxWidth: number) => {
    const width = Math.max(2, maxWidth - TEXT_WRAP_SAFETY);
    return safeMultiline(value)
      .split("\n")
      .flatMap((paragraph) => wrapParagraph(paragraph, width));
  };

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const left = 7.5;
  const top = 7;
  const bottom = pageH - 9;
  const fullW = pageW - left * 2;

  const topWidths = [15, 38, 15, 24, 15, 24, 25, 39];
  const topicWidthsOriginal = [15, 38, 15, 18, 17, 20, 72];
  const topicWidthsAppeal = [14, 38, 14, 17, 16, 18, 52, 26];
  let widths = topWidths;
  let y = top;

  const setWidths = (next: number[]) => {
    widths = next;
  };

  const xOf = (i: number) => left + widths.slice(0, i).reduce((a, b) => a + b, 0);
  const wOf = (i: number, span = 1) => widths.slice(i, i + span).reduce((a, b) => a + b, 0);

  const fill = (c: [number, number, number]) => doc.setFillColor(c[0], c[1], c[2]);
  const stroke = (c: [number, number, number]) => doc.setDrawColor(c[0], c[1], c[2]);

  const rect = (x: number, yy: number, w: number, h: number, bg: [number, number, number], border = GRID) => {
    fill(bg);
    stroke(border);
    doc.setLineWidth(0.16);
    doc.rect(x, yy, w, h, "FD");
  };

  const writeText = (value: unknown, x: number, yy: number, w: number, h: number, opts: TextOptions = {}) => {
    setFont(opts.bold ? "bold" : "normal");
    const size = opts.size ?? 7.2;
    const leading = opts.leading ?? 0.46;
    doc.setFontSize(size);
    const color = opts.color ?? BLACK;
    doc.setTextColor(color[0], color[1], color[2]);

    const wrapWidth = Math.max(2, w - TEXT_INNER_PAD_X * 2);
    const lines = wrapPdfText(value, wrapWidth);
    const shown = opts.maxLines ? lines.slice(0, opts.maxLines) : lines;
    const lineH = size * leading;
    const blockH = shown.length * lineH;
    const autoMiddle = opts.valign === "middle" || (opts.valign === "auto" && shown.length <= 2 && h >= 14);
    const startY = autoMiddle ? yy + Math.max(2.2, (h - blockH) / 2 + lineH * 0.78) : yy + 3.8;

    shown.forEach((line: string, index: number) => {
      const align = opts.align || "left";
      const tx = align === "center" ? x + w / 2 : align === "right" ? x + w - TEXT_INNER_PAD_X : x + TEXT_INNER_PAD_X;
      const baselineY = startY + index * lineH;
      doc.text(line, tx, baselineY, { align });
      if (opts.link) {
        const textW = Math.min(doc.getTextWidth(line), Math.max(2, wrapWidth - TEXT_WRAP_SAFETY));
        const linkX = align === "center" ? tx - textW / 2 : align === "right" ? tx - textW : tx;
        doc.link(linkX, baselineY - lineH * 0.82, textW, lineH, { url: opts.link });
        stroke(color);
        doc.setLineWidth(0.12);
        doc.line(linkX, baselineY + 0.45, linkX + textW, baselineY + 0.45);
        stroke(GRID);
      }
    });
  };

  const cell = (col: number, yy: number, span: number, h: number, value: unknown, bg: [number, number, number], opts: TextOptions = {}) => {
    const x = xOf(col);
    const w = wOf(col, span);
    rect(x, yy, w, h, bg);
    writeText(value, x, yy, w, h, opts);
  };

  const label = (col: number, yy: number, span: number, h: number, value: string) => {
    cell(col, yy, span, h, value, PURPLE, {
      bold: true,
      size: 6.8,
      color: WHITE,
      align: "center",
      valign: "middle",
      maxLines: 3,
    });
  };

  const value = (col: number, yy: number, span: number, h: number, val: unknown, bg = LIGHT_PURPLE, opts: TextOptions = {}) => {
    cell(col, yy, span, h, val, bg, {
      bold: opts.bold ?? true,
      size: opts.size ?? 7.2,
      valign: opts.valign ?? "auto",
      align: opts.align ?? "left",
      maxLines: opts.maxLines ?? Math.max(1, Math.floor((h - 3) / 2.4)),
      leading: opts.leading ?? 0.46,
      color: opts.color,
      link: opts.link,
    });
  };

  const purpleRow = (yy: number, h: number, title: string, size = 7.4) => {
    rect(left, yy, fullW, h, DARK_PURPLE, DARK_PURPLE);
    writeText(title, left, yy, fullW, h, {
      bold: true,
      size,
      color: WHITE,
      valign: "middle",
      maxLines: 1,
    });
  };


  const lineHeight = (size: number, leading = BODY_LINE_SPACING) => size * leading;

  const measureTextLines = (value: unknown, w: number, size = 7, pad = TEXT_INNER_PAD_X * 2) => {
    setFont("normal");
    doc.setFontSize(size);
    return wrapPdfText(value, Math.max(2, w - pad));
  };

  const measureTextHeight = (value: unknown, w: number, size = 7, leading = 0.34, padY = 5) => {
    const lines = measureTextLines(value, w, size);
    return Math.max(0, lines.length * lineHeight(size, leading) + padY);
  };

  const autoRowHeight = (values: Array<{ value: unknown; w: number; size?: number; leading?: number; padY?: number }>, minH: number, maxH: number) => {
    const measured = values.map((item) =>
      measureTextHeight(item.value, item.w, item.size ?? BODY_TEXT_SIZE, item.leading ?? BODY_LINE_SPACING, item.padY ?? 4.2)
    );
    return Math.max(minH, Math.min(maxH, Math.max(...measured)));
  };

  const fitLinesForHeight = (h: number, size = 7, leading = 0.34, padY = 4) => {
    return Math.max(1, Math.floor((h - padY) / lineHeight(size, leading)));
  };

  const splitTextLines = (value: unknown, w: number, size: number) => {
    setFont("normal");
    doc.setFontSize(size);
    return wrapPdfText(value, Math.max(2, w - TEXT_INNER_PAD_X * 2));
  };

  const richRunFontStyle = (run: RichTextRun): "normal" | "bold" | "italic" | "bolditalic" => {
    if (run.bold && run.italic) return "bolditalic";
    if (run.bold) return "bold";
    if (run.italic) return "italic";
    return "normal";
  };

  const richRunColor = (value?: string): [number, number, number] => {
    const match = String(value || "").match(/^#([0-9a-f]{6})$/i);
    if (!match) return BLACK;
    return [
      Number.parseInt(match[1].slice(0, 2), 16),
      Number.parseInt(match[1].slice(2, 4), 16),
      Number.parseInt(match[1].slice(4, 6), 16),
    ];
  };

  const sameRichStyle = (leftRun: RichTextRun, rightRun: RichTextRun) =>
    Boolean(leftRun.bold) === Boolean(rightRun.bold) &&
    Boolean(leftRun.italic) === Boolean(rightRun.italic) &&
    Boolean(leftRun.underline) === Boolean(rightRun.underline) &&
    String(leftRun.color || "").toLowerCase() === String(rightRun.color || "").toLowerCase();

  const layoutTextRuns = (sourceRuns: RichTextRun[], w: number, size: number): RichTextRun[][] => {
    const runs = sourceRuns.length ? sourceRuns : [{ text: "-" }];
    const fullText = runs.map((run) => run.text).join("");
    const maxWidth = Math.max(2, w - TEXT_INNER_PAD_X * 2 - TEXT_WRAP_SAFETY);
    const lines: RichTextRun[][] = [[]];
    let currentWidth = 0;

    const appendRuns = (target: RichTextRun[], additions: RichTextRun[]) => {
      additions.forEach((run) => {
        if (!run.text) return;
        const previous = target[target.length - 1];
        if (previous && sameRichStyle(previous, run)) previous.text += run.text;
        else target.push({ ...run });
      });
    };

    const sliceRuns = (start: number, end: number) => {
      const sliced: RichTextRun[] = [];
      let offset = 0;
      runs.forEach((run) => {
        const runStart = offset;
        const runEnd = offset + run.text.length;
        offset = runEnd;
        if (end <= runStart || start >= runEnd) return;
        const text = run.text.slice(Math.max(0, start - runStart), Math.min(run.text.length, end - runStart));
        appendRuns(sliced, [{ ...run, text }]);
      });
      return sliced;
    };

    const measureRuns = (items: RichTextRun[]) => {
      return items.reduce((sum, run) => {
        setFont(richRunFontStyle(run));
        doc.setFontSize(size);
        return sum + doc.getTextWidth(run.text);
      }, 0);
    };

    const splitStyledToken = (items: RichTextRun[]) => {
      const chunks: RichTextRun[][] = [];
      let chunk: RichTextRun[] = [];
      let chunkWidth = 0;

      items.forEach((run) => {
        const graphemes = graphemeSegmenter
          ? Array.from(graphemeSegmenter.segment(run.text), (item) => item.segment)
          : Array.from(run.text);
        graphemes.forEach((grapheme) => {
          setFont(richRunFontStyle(run));
          doc.setFontSize(size);
          const graphemeWidth = doc.getTextWidth(grapheme);
          if (chunk.length && chunkWidth + graphemeWidth > maxWidth) {
            chunks.push(chunk);
            chunk = [];
            chunkWidth = 0;
          }
          appendRuns(chunk, [{ ...run, text: grapheme }]);
          chunkWidth += graphemeWidth;
        });
      });

      if (chunk.length) chunks.push(chunk);
      return chunks;
    };

    const tokenRanges: Array<{ start: number; end: number; newline?: boolean }> = [];
    const addRange = (start: number, end: number) => {
      let cursor = start;
      while (cursor < end) {
        const newlineIndex = fullText.indexOf("\n", cursor);
        if (newlineIndex < 0 || newlineIndex >= end) {
          tokenRanges.push({ start: cursor, end });
          break;
        }
        if (newlineIndex > cursor) tokenRanges.push({ start: cursor, end: newlineIndex });
        tokenRanges.push({ start: newlineIndex, end: newlineIndex + 1, newline: true });
        cursor = newlineIndex + 1;
      }
    };

    if (wordSegmenter) {
      Array.from(wordSegmenter.segment(fullText)).forEach((segment) => {
        addRange(segment.index, segment.index + segment.segment.length);
      });
    } else {
      const expression = /\s+|[^\s]+/gu;
      let match: RegExpExecArray | null;
      while ((match = expression.exec(fullText))) {
        addRange(match.index, match.index + match[0].length);
      }
    }

    const startNewLine = () => {
      lines.push([]);
      currentWidth = 0;
    };

    tokenRanges.forEach((range) => {
      if (range.newline) {
        startNewLine();
        return;
      }

      const text = fullText.slice(range.start, range.end);
      const tokenRuns = sliceRuns(range.start, range.end);
      const isWhitespace = /^\s+$/.test(text);
      if (isWhitespace && !lines[lines.length - 1].length) return;

      const tokenWidth = measureRuns(tokenRuns);
      if (currentWidth + tokenWidth <= maxWidth) {
        appendRuns(lines[lines.length - 1], tokenRuns);
        currentWidth += tokenWidth;
        return;
      }

      if (isWhitespace) {
        startNewLine();
        return;
      }

      if (lines[lines.length - 1].length) startNewLine();
      if (tokenWidth <= maxWidth) {
        appendRuns(lines[lines.length - 1], tokenRuns);
        currentWidth = tokenWidth;
        return;
      }

      const chunks = splitStyledToken(tokenRuns);
      chunks.forEach((chunk, index) => {
        if (index > 0) startNewLine();
        appendRuns(lines[lines.length - 1], chunk);
        currentWidth = measureRuns(chunk);
      });
    });

    while (lines.length > 1 && !lines[lines.length - 1].length) lines.pop();
    return lines.length ? lines : [[{ text: "-" }]];
  };

  const layoutRichTextLines = (value: unknown, w: number, size: number): RichTextRun[][] => {
    const runs = parseRichTextRuns(value);
    if (!runs.some(run => run.image)) return layoutTextRuns(runs, w, size);
    const lines: RichTextRun[][] = [];
    let textRuns: RichTextRun[] = [];
    const flush = () => { if (textRuns.some(run => run.text)) lines.push(...layoutTextRuns(textRuns, w, size)); textRuns = []; };
    runs.forEach(run => {
      if (!run.image) { textRuns.push(run); return; }
      flush();
      const image = inlineImages.get(run.image.url);
      if (!image?.dataUrl) {
        if (!recoveryCopy) throw new Error("ไม่พบรูปใน Assessment Reason สำหรับ PDF");
        lines.push(...layoutTextRuns([{ text: "[Evidence image unavailable in recovery copy]" }], w, size));
        return;
      }
      const ratio = image.width / image.height;
      const imageWidth = Math.min(w - TEXT_INNER_PAD_X * 2, 110 * ratio);
      lines.push([{ ...run, pdfImageWidth: imageWidth, pdfImageHeight: imageWidth / ratio } as PdfImageRun]);
    });
    flush();
    return lines;
  };

  const richLineHeight = (line: RichTextRun[], size: number, leading: number) => {
    const image = line.find(run => run.image) as PdfImageRun | undefined;
    return image ? (image.pdfImageHeight || 0) + 4 : lineHeight(size, leading);
  };
  const richLinesHeight = (lines: RichTextRun[][], size: number, leading: number) =>
    lines.reduce((height, line) => height + richLineHeight(line, size, leading), 0);
  const fitRichLines = (lines: RichTextRun[][], start: number, height: number, size: number, leading: number, padding: number) => {
    let count = 0, used = padding;
    for (let index = start; index < lines.length; index++) {
      const next = richLineHeight(lines[index], size, leading);
      if (used + next > height) break;
      used += next; count++;
    }
    return count;
  };

  const drawRichTextLines = (
    lines: RichTextRun[][],
    x: number,
    yy: number,
    w: number,
    h: number,
    size: number,
    leading: number,
    valign: "top" | "middle" = "top"
  ) => {
    const lineH = lineHeight(size, leading);
    const blockH = richLinesHeight(lines, size, leading);
    const startY = valign === "middle" ? yy + Math.max(2.2, (h - blockH) / 2 + lineH * 0.78) : yy + 3.8;
    let offsetY = 0;
    lines.forEach((line) => {
      let currentX = x + TEXT_INNER_PAD_X;
      const baselineY = startY + offsetY;
      const imageRun = line.find(run => run.image) as PdfImageRun | undefined;
      offsetY += richLineHeight(line, size, leading);
      if (imageRun?.image) {
        const image = inlineImages.get(imageRun.image.url)!;
        const imageW = imageRun.pdfImageWidth!, imageH = imageRun.pdfImageHeight!;
        doc.addImage(image.dataUrl, "JPEG", x + (w - imageW) / 2, baselineY - lineH * 0.78 + 1, imageW, imageH);
        return;
      }
      line.forEach((run) => {
        setFont(richRunFontStyle(run));
        doc.setFontSize(size);
        const color = richRunColor(run.color);
        doc.setTextColor(color[0], color[1], color[2]);
        doc.text(run.text, currentX, baselineY);
        const segmentWidth = Math.min(
          doc.getTextWidth(run.text),
          Math.max(0, x + w - TEXT_INNER_PAD_X - TEXT_WRAP_SAFETY - currentX)
        );
        if (run.underline && segmentWidth > 0) {
          doc.setDrawColor(color[0], color[1], color[2]);
          doc.setLineWidth(0.12);
          doc.line(currentX, baselineY + 0.45, currentX + segmentWidth, baselineY + 0.45);
        }
        currentX += segmentWidth;
      });
    });
    stroke(GRID);
  };

  const drawRichTextCell = (
    col: number,
    yy: number,
    span: number,
    h: number,
    lines: RichTextRun[][],
    bg: [number, number, number],
    size: number,
    leading: number,
    valign: "top" | "middle" = "top"
  ) => {
    const x = xOf(col);
    const w = wOf(col, span);
    rect(x, yy, w, h, bg);
    drawRichTextLines(lines, x, yy, w, h, size, leading, valign);
  };

  const drawWideRichTextRow = ({
    labelText,
    text,
    size,
    leading,
    minH,
    padY,
  }: {
    labelText: string;
    text: unknown;
    size: number;
    leading: number;
    minH: number;
    padY: number;
  }) => {
    const lines = layoutRichTextLines(text, wOf(1, 7), size);
    let index = 0;
    while (index < lines.length) {
      if (bottom - y < Math.max(minH, richLineHeight(lines[index], size, leading) + padY)) {
        doc.addPage();
        y = top;
      }
      const fitCount = Math.max(1, fitRichLines(lines, index, bottom - y, size, leading, padY));
      const chunk = lines.slice(index, index + fitCount);
      const rowH = Math.max(minH, richLinesHeight(chunk, size, leading) + padY);
      label(0, y, 1, rowH, index === 0 ? labelText : `${labelText}\n(cont.)`);
      drawRichTextCell(1, y, 7, rowH, chunk, LIGHT_PURPLE, size, leading, "top");
      y += rowH;
      index += chunk.length;
      if (index < lines.length) {
        doc.addPage();
        y = top;
      }
    }
  };

  const drawWideTextRow = ({
    labelText,
    text,
    size,
    leading,
    minH,
    padY,
  }: {
    labelText: string;
    text: unknown;
    size: number;
    leading: number;
    minH: number;
    padY: number;
  }) => {
    const lines = splitTextLines(text, wOf(1, 7), size);
    let index = 0;
    while (index < lines.length) {
      const available = bottom - y;
      if (available < minH) {
        doc.addPage();
        y = top;
      }
      const fitCount = Math.max(1, fitLinesForHeight(bottom - y, size, leading, padY));
      const chunk = lines.slice(index, index + fitCount);
      const rowH = Math.max(minH, chunk.length * lineHeight(size, leading) + padY);
      label(0, y, 1, rowH, index === 0 ? labelText : `${labelText}\n(cont.)`);
      value(1, y, 7, rowH, chunk.join("\n"), LIGHT_PURPLE, {
        size,
        valign: "top",
        maxLines: chunk.length,
        leading,
        bold: false,
      });
      y += rowH;
      index += chunk.length;
      if (index < lines.length) {
        doc.addPage();
        y = top;
      }
    }
  };

  const normalizeUrlForPdf = (value: unknown) => {
    const raw = safeText(value, "-");
    if (raw === "-") return raw;
    const compact = raw.length > 170 ? `${raw.slice(0, 112)} ... ${raw.slice(-42)}` : raw;
    return compact.replace(/([/?&=._#%-])/g, "$1 ").replace(/\s+/g, " ").trim();
  };

  const pdfLinkUrl = (value: unknown) => {
    const raw = safeText(value, "");
    return /^https?:\/\//i.test(raw) ? raw : undefined;
  };

  const addPageIfNeeded = (neededHeight: number) => {
    if (y + neededHeight > bottom) {
      doc.addPage();
      y = top;
    }
  };

  const formatCallDateForPdf = (value: unknown) => {
    return formatPdfDate(value, "");
  };

  const drawCallLogSection = () => {
    const callLogs = Array.isArray(caseItem.callLogs)
      ? caseItem.callLogs.filter((item: any) =>
          item && (
            safeText(item.phoneNumber, "") ||
            safeText(item.callDate, "") ||
            safeText(item.callTime, "") ||
            safeText(item.duration, "") ||
            safeText(item.note, "") ||
            safeText(item.recordingUrl, "")
          )
        )
      : [];
    if (!callLogs.length) return;

    const text = callLogs.map((item: any, index: number) => {
      const header = [
        `${index + 1}. ${safeText(item.direction, "Outbound")}`,
        safeText(item.phoneNumber, ""),
        [formatCallDateForPdf(item.callDate), safeText(item.callTime, "")].filter(Boolean).join(" "),
        safeText(item.duration, "") ? `Duration ${safeText(item.duration, "")}` : "",
      ].filter(Boolean).join(" | ");
      const note = safeText(item.note, "");
      const voice = safeText(item.recordingUrl, "") ? "Voice Recording: Available in QA Dashboard" : "";
      return [header, note ? `Note: ${note}` : "", voice].filter(Boolean).join("\n");
    }).join("\n\n");

    drawWideTextRow({
      labelText: "Call Log /\nVoice",
      text,
      size: CASE_DESCRIPTION_TEXT_SIZE,
      leading: CASE_DESCRIPTION_LINE_SPACING,
      minH: 14,
      padY: 5,
    });
  };

  const reportScore = includeAppeal ? num(caseItem.finalScore) : originalScore(caseItem);
  const grade = safeText(caseItem.grade || scoreGrade(reportScore));
  const isTestCase = isTestCaseEvaluation(caseItem);
  const safeCaseId = caseIdForFileName(caseItem.caseId);
  const fileSuffix = includeAppeal ? "case_detail_appeal" : "original_pdf";
  const title = includeAppeal ? `${caseItem.caseId} Appeal PDF` : `${caseItem.caseId} Original PDF`;

  const drawOriginalTop = () => {
    setWidths(topWidths);
    purpleRow(y, 6, isTestCase ? "TEST Case Detail - Excluded from official results" : "Case Detail");
    y += 6;
    purpleRow(y, 6, "Select Case ID directly in Control_Panel. This page now shows the original evaluated case by Selected Case ID.", 5.8);
    y += 10;
    purpleRow(y, 5, "Current Selection");
    y += 8;

    const firstSelectionRowH = autoRowHeight(
      [
        { value: caseItem.agent, w: wOf(1, 2), size: 6.8, padY: 4 },
        { value: caseItem.monthLabel || caseItem.monthKey, w: wOf(4), size: 6.8, padY: 4 },
        { value: caseItem.caseId, w: wOf(6, 2), size: 7.4, padY: 4 },
      ],
      9,
      12
    );
    label(0, y, 1, firstSelectionRowH, "Agent");
    value(1, y, 2, firstSelectionRowH, caseItem.agent, LIGHT_PURPLE, { align: "center", valign: "middle", maxLines: 2, size: 6.8 });
    label(3, y, 1, firstSelectionRowH, "Month");
    value(4, y, 1, firstSelectionRowH, caseItem.monthLabel || caseItem.monthKey, LIGHT_PURPLE, { align: "center", valign: "middle", maxLines: 1, size: 6.8 });
    label(5, y, 1, firstSelectionRowH, "Case ID");
    value(6, y, 2, firstSelectionRowH, caseItem.caseId, LIGHT_PURPLE, { align: "center", valign: "middle", maxLines: 1, size: 7.4 });
    y += firstSelectionRowH;

    const auditText = formatPdfDateOrTime(caseItem.auditTimestamp || caseItem.auditDate);
    const lastUpdatedText = formatPdfDateTime(caseItem.lastUpdatedAt, "");
    const auditLabelText = lastUpdatedText ? "Audit Date\nLast Updated" : "Audit Date";
    const auditValueText = lastUpdatedText ? `${auditText}\n${lastUpdatedText}` : auditText;
    const caseDateText = formatPdfDate(caseItem.caseDate || caseItem.createdAt || caseItem.caseCreatedAt || caseItem.auditDate || caseItem.auditTimestamp);
    const secondSelectionRowH = autoRowHeight(
      [
        { value: auditValueText, w: wOf(1), size: 6.2, padY: lastUpdatedText ? 5.2 : 4 },
        { value: caseDateText, w: wOf(3), size: 6.4, padY: 4 },
        { value: reportScore.toFixed(2), w: wOf(5), size: 8.2, padY: 4 },
        { value: grade, w: wOf(7), size: 8.2, padY: 4 },
      ],
      10,
      lastUpdatedText ? 18 : 14
    );
    label(0, y, 1, secondSelectionRowH, auditLabelText);
    value(1, y, 1, secondSelectionRowH, auditValueText, LIGHT_PURPLE, { align: "center", valign: "middle", maxLines: lastUpdatedText ? 2 : 1, size: 6.2 });
    label(2, y, 1, secondSelectionRowH, "Case Date");
    value(3, y, 1, secondSelectionRowH, caseDateText, LIGHT_PURPLE, { align: "center", valign: "middle", maxLines: 2, size: 6.4 });
    label(4, y, 1, secondSelectionRowH, "Final Score");
    value(5, y, 1, secondSelectionRowH, reportScore.toFixed(2), LIGHT_PURPLE, { align: "center", valign: "middle", size: 8.2, maxLines: 1 });
    label(6, y, 1, secondSelectionRowH, "Case Grade");
    value(7, y, 1, secondSelectionRowH, grade, LIGHT_PURPLE, { align: "center", valign: "middle", size: 8.2, maxLines: 1 });
    y += secondSelectionRowH;

    const inquiryText = caseItem.inquiryTh || caseItem.inquiryEn || "-";
    const inquiryRowH = Math.max(12, Math.min(28, measureTextHeight(inquiryText, wOf(3, 5), BODY_TEXT_SIZE, BODY_LINE_SPACING, 5)));
    addPageIfNeeded(inquiryRowH);
    label(0, y, 1, inquiryRowH, "Critical Error");
    value(1, y, 1, inquiryRowH, "NO", LIGHT_PURPLE, { align: "center", valign: "middle", maxLines: 1, size: 6.6 });
    label(2, y, 1, inquiryRowH, "Customer\nInquiry");
    value(3, y, 5, inquiryRowH, inquiryText, LIGHT_PURPLE, {
      align: "left",
      size: BODY_TEXT_SIZE,
      valign: "middle",
      maxLines: fitLinesForHeight(inquiryRowH, BODY_TEXT_SIZE, BODY_LINE_SPACING, 6),
      leading: BODY_LINE_SPACING,
      bold: false,
    });
    y += inquiryRowH;

    const caseUrlRaw = caseItem.caseUrl || "-";
    const caseUrlText = normalizeUrlForPdf(caseUrlRaw);
    const caseUrlRowH = Math.max(7, Math.min(13, measureTextHeight(caseUrlText, wOf(1, 7), 5.1, 0.33, 3.8)));
    addPageIfNeeded(caseUrlRowH);
    label(0, y, 1, caseUrlRowH, "Case URL");
    value(1, y, 7, caseUrlRowH, caseUrlText, LIGHT_PURPLE, {
      size: 5.1,
      valign: "middle",
      maxLines: fitLinesForHeight(caseUrlRowH, 5.1, 0.33, 5),
      leading: 0.33,
      bold: false,
      color: pdfLinkUrl(caseUrlRaw) ? [37, 99, 235] : BLACK,
      link: pdfLinkUrl(caseUrlRaw),
    });
    y += caseUrlRowH;

    drawWideRichTextRow({
      labelText: "Case\nDescription",
      text: caseItem.caseDescription || "-",
      size: CASE_DESCRIPTION_TEXT_SIZE,
      leading: CASE_DESCRIPTION_LINE_SPACING,
      minH: 18,
      padY: 5,
    });

    const processReferenceText = safeMultiline(caseItem.processReference, "");
    if (processReferenceText) {
      drawWideRichTextRow({
        labelText: "Process\nReference",
        text: caseItem.processReference,
        size: CASE_DESCRIPTION_TEXT_SIZE,
        leading: CASE_DESCRIPTION_LINE_SPACING,
        minH: 14,
        padY: 5,
      });
    }

    drawCallLogSection();

    const imageUrlRaw = caseItem.caseImageUrl || "-";
    const imageUrlText = normalizeUrlForPdf(imageUrlRaw);
    const imageUrlRowH = Math.max(7, Math.min(12, measureTextHeight(imageUrlText, wOf(1, 7), 5.1, 0.33, 3.8)));
    addPageIfNeeded(imageUrlRowH);
    label(0, y, 1, imageUrlRowH, "Case Image\nURL");
    value(1, y, 7, imageUrlRowH, imageUrlText, LIGHT_PURPLE, {
      size: 5.1,
      valign: "middle",
      maxLines: fitLinesForHeight(imageUrlRowH, 5.1, 0.33, 5),
      leading: 0.33,
      bold: false,
      color: pdfLinkUrl(imageUrlRaw) ? [37, 99, 235] : BLACK,
      link: pdfLinkUrl(imageUrlRaw),
    });
    y += imageUrlRowH + 3;
  };

  const drawAppealTop = () => {
    setWidths(topWidths);
    purpleRow(y, 6, isTestCase ? "TEST Case Detail - Appeal / Revised" : "Case Detail - Appeal / Revised");
    y += 6;
    purpleRow(
      y,
      6,
      "This sheet matches Appeal_Data by Selected Case ID + Appeal Version. Keep original values untouched and use revised values when present.",
      5.5
    );
    y += 10;
    purpleRow(y, 5, "Current Selection");
    y += 8;

    const appealSelectionRowH = autoRowHeight(
      [
        { value: caseItem.agent, w: wOf(1, 2), size: 6.8, padY: 4 },
        { value: caseItem.monthLabel || caseItem.monthKey, w: wOf(4), size: 6.8, padY: 4 },
        { value: caseItem.appealVersion || "REV1", w: wOf(6, 2), size: 7.2, padY: 4 },
      ],
      9,
      13
    );
    label(0, y, 1, appealSelectionRowH, "Agent");
    value(1, y, 2, appealSelectionRowH, caseItem.agent, LIGHT_PURPLE, { align: "center", valign: "middle", maxLines: 2, size: 6.8 });
    label(3, y, 1, appealSelectionRowH, "Month");
    value(4, y, 1, appealSelectionRowH, caseItem.monthLabel || caseItem.monthKey, LIGHT_PURPLE, { align: "center", valign: "middle", maxLines: 2, size: 6.8 });
    label(5, y, 1, appealSelectionRowH, "Appeal Ver.");
    value(6, y, 2, appealSelectionRowH, caseItem.appealVersion || "REV1", LIGHT_PURPLE, { align: "center", valign: "middle", maxLines: 2, size: 7.2 });
    y += appealSelectionRowH;

    const appealAuditText = formatPdfDateOrTime(caseItem.auditTimestamp || caseItem.auditDate);
    const appealLastUpdatedText = formatPdfDateTime(caseItem.lastUpdatedAt, "");
    const appealAuditLabelText = appealLastUpdatedText ? "Audit Date\nLast Updated" : "Audit Date";
    const appealAuditValueText = appealLastUpdatedText ? `${appealAuditText}\n${appealLastUpdatedText}` : appealAuditText;
    const appealSecondRowH = autoRowHeight(
      [
        { value: appealAuditValueText, w: wOf(1), size: 6.2, padY: appealLastUpdatedText ? 5.2 : 4 },
        { value: caseItem.caseId, w: wOf(3), size: 7.2, padY: 4 },
        { value: reportScore.toFixed(2), w: wOf(5), size: 8.4, padY: 4 },
        { value: grade, w: wOf(7), size: 8.4, padY: 4 },
      ],
      10,
      appealLastUpdatedText ? 18 : 15
    );
    label(0, y, 1, appealSecondRowH, appealAuditLabelText);
    value(1, y, 1, appealSecondRowH, appealAuditValueText, LIGHT_PURPLE, { align: "center", valign: "middle", maxLines: appealLastUpdatedText ? 2 : 1, size: 6.2 });
    label(2, y, 1, appealSecondRowH, "Case ID");
    value(3, y, 1, appealSecondRowH, caseItem.caseId, LIGHT_PURPLE, { align: "center", valign: "middle", maxLines: 2, size: 7.2 });
    label(4, y, 1, appealSecondRowH, "Final Score");
    value(5, y, 1, appealSecondRowH, reportScore.toFixed(2), LIGHT_PURPLE, { align: "center", valign: "middle", size: 8.4, maxLines: 1 });
    label(6, y, 1, appealSecondRowH, "Case Grade");
    value(7, y, 1, appealSecondRowH, grade, LIGHT_PURPLE, { align: "center", valign: "middle", size: 8.4, maxLines: 1 });
    y += appealSecondRowH;

    const inquiryText = caseItem.inquiryTh || caseItem.inquiryEn || "-";
    const inquiryRowH = Math.max(12, Math.min(30, measureTextHeight(inquiryText, wOf(3, 5), BODY_TEXT_SIZE, BODY_LINE_SPACING, 5)));
    addPageIfNeeded(inquiryRowH);
    label(0, y, 1, inquiryRowH, "Critical Error");
    value(1, y, 1, inquiryRowH, "NO", LIGHT_PURPLE, { align: "center", valign: "middle", maxLines: 2 });
    label(2, y, 1, inquiryRowH, "Customer\nInquiry");
    value(3, y, 5, inquiryRowH, inquiryText, LIGHT_PURPLE, {
      align: "left",
      size: BODY_TEXT_SIZE,
      valign: "middle",
      maxLines: fitLinesForHeight(inquiryRowH, BODY_TEXT_SIZE, BODY_LINE_SPACING, 6),
      leading: BODY_LINE_SPACING,
    });
    y += inquiryRowH;

    const caseUrlRaw = caseItem.caseUrl || "-";
    const caseUrlText = normalizeUrlForPdf(caseUrlRaw);
    const caseUrlRowH = Math.max(7, Math.min(13, measureTextHeight(caseUrlText, wOf(1, 7), 5.4, 0.34, 3.8)));
    addPageIfNeeded(caseUrlRowH);
    label(0, y, 1, caseUrlRowH, "Case URL");
    value(1, y, 7, caseUrlRowH, caseUrlText, LIGHT_PURPLE, {
      size: 5.4,
      valign: "top",
      maxLines: fitLinesForHeight(caseUrlRowH, 5.4, 0.34, 5),
      leading: 0.34,
      color: pdfLinkUrl(caseUrlRaw) ? [37, 99, 235] : BLACK,
      link: pdfLinkUrl(caseUrlRaw),
    });
    y += caseUrlRowH;

    label(0, y, 1, 8, "Appeal Status");
    value(1, y, 1, 8, appealStatusLabel(caseItem.appealStatus || "Approved"), LIGHT_PURPLE, { align: "center", maxLines: 2 });
    label(2, y, 1, 8, "Comment Status");
    value(3, y, 1, 8, appealStatusLabel(caseItem.commentStatus || "Approved"), LIGHT_PURPLE, { align: "center", maxLines: 2 });
    label(4, y, 1, 8, "Review Type");
    value(5, y, 3, 8, "Revised", LIGHT_PURPLE, { align: "center", maxLines: 1 });
    y += 8;

    const remarkText = caseItem.remark || "Rewrite / score unchanged";
    const remarkRowH = Math.max(16, Math.min(44, measureTextHeight(remarkText, wOf(1, 7), BODY_TEXT_SIZE, BODY_LINE_SPACING, 5)));
    addPageIfNeeded(remarkRowH);
    label(0, y, 1, remarkRowH, "Remark");
    value(1, y, 7, remarkRowH, remarkText, LIGHT_PURPLE, {
      size: BODY_TEXT_SIZE,
      valign: "middle",
      maxLines: fitLinesForHeight(remarkRowH, BODY_TEXT_SIZE, BODY_LINE_SPACING, 7),
      leading: BODY_LINE_SPACING,
    });
    y += remarkRowH;

    drawWideRichTextRow({
      labelText: "Case\nDescription",
      text: caseItem.caseDescription || "Revised",
      size: CASE_DESCRIPTION_TEXT_SIZE,
      leading: CASE_DESCRIPTION_LINE_SPACING,
      minH: 18,
      padY: 5,
    });

    const processReferenceText = safeMultiline(caseItem.processReference, "");
    if (processReferenceText) {
      drawWideRichTextRow({
        labelText: "Process\nReference",
        text: caseItem.processReference,
        size: CASE_DESCRIPTION_TEXT_SIZE,
        leading: CASE_DESCRIPTION_LINE_SPACING,
        minH: 14,
        padY: 5,
      });
    }

    drawCallLogSection();

    const imageUrlRaw = caseItem.caseImageUrl || safeText(caseItem.appealVersion, "REV1");
    const imageUrlText = normalizeUrlForPdf(imageUrlRaw);
    const imageUrlRowH = Math.max(7, Math.min(12, measureTextHeight(imageUrlText, wOf(1, 7), 6.2, 0.34, 3.8)));
    addPageIfNeeded(imageUrlRowH);
    label(0, y, 1, imageUrlRowH, "Case Image\nURL");
    value(1, y, 7, imageUrlRowH, imageUrlText, LIGHT_PURPLE, {
      size: 6.2,
      valign: "middle",
      maxLines: fitLinesForHeight(imageUrlRowH, 6.2, 0.34, 5),
      leading: 0.34,
      color: pdfLinkUrl(imageUrlRaw) ? [37, 99, 235] : BLACK,
      link: pdfLinkUrl(imageUrlRaw),
    });
    y += imageUrlRowH + 3;
  };

  const drawTopicTitle = () => {
    purpleRow(y, 6, "Detailed Topic Scores");
    y += 8;
  };

  const drawTopicHeader = () => {
    setWidths(includeAppeal ? topicWidthsAppeal : topicWidthsOriginal);
    label(0, y, 1, 8, "Topic");
    label(1, y, 1, 8, "Description");
    label(2, y, 1, 8, "Score");
    label(3, y, 1, 8, "Max");
    label(4, y, 1, 8, "Score %");
    label(5, y, 1, 8, "Status");
    if (includeAppeal) {
      label(6, y, 1, 8, "Evaluation Comment");
      label(7, y, 1, 8, "Appeal Reason");
    } else {
      label(6, y, 1, 8, "Evaluation Comment");
    }
    y += 8;
  };

  const newTopicPage = () => {
    doc.addPage();
    y = top;
    drawTopicTitle();
    drawTopicHeader();
  };

  if (includeAppeal) drawAppealTop();
  else drawOriginalTop();

  drawTopicTitle();
  drawTopicHeader();

  const revisedMap = new Map((caseItem.revisedTopics || []).map((topic: any) => [topic.code, topic]));
  const revisedCodes = new Set(caseItem.displayRevisedTopicCodes || []);
  const topics = (caseItem.topics || []).filter((topic: any) => num(topic.max) > 0);

  topics.forEach((topic: any) => {
    const revised = revisedMap.get(topic.code) as any;
    const isRevised = Boolean(includeAppeal && revised && revisedCodes.has(topic.code));
    const active = isRevised ? revised : topic;
    const score = num(active.score, num(topic.score));
    const max = num(active.max, num(topic.max));
    const pct = normalizePct(active.pct, score, max);
    const description = formatDescriptionText(active.label || topic.label);
    const comment = active.comment || topic.comment || "-";
    const appealReason = topicAppealReason(topic, revised, isRevised);

    const descriptionLines = splitTextLines(description, wOf(1), BODY_TEXT_SIZE);
    const commentLines = layoutRichTextLines(comment, wOf(6), SMALL_BODY_TEXT_SIZE);
    const issueTagsHtml = active.pdfIssueTagsIncluded
      ? ""
      : caseIssueTagsPdfHtml(active.issueTags ?? topic.issueTags);
    if (issueTagsHtml) {
      commentLines.push([], ...layoutRichTextLines(issueTagsHtml, wOf(6), SMALL_BODY_TEXT_SIZE));
    }
    const appealLines = includeAppeal ? layoutRichTextLines(appealReason, wOf(7), SMALL_BODY_TEXT_SIZE) : [];
    const baseRowH = includeAppeal ? 24 : 18;
    // Keep all Actions inside the existing topic; this also runs after the production table patches.
    const inlineActions = appealActionTopicPdfHtml(caseItem.appealActionHistory || [], String(topic.code));
    const originalComment = includeAppeal && inlineActions ? `<div><strong>Original Comment</strong></div>${sanitizeRichTextHtml(topic.comment || "-")}${caseIssueTagsPdfHtml(active.issueTags ?? topic.issueTags)}` : "";
    const topicHistory = inlineActions ? originalComment + inlineActions : includeAppeal ? topic.pdfAppealDetailHtml || "" : "";
    if (topicHistory) {
      const historyLines = layoutRichTextLines(topicHistory, wOf(includeAppeal ? 7 : 6), SMALL_BODY_TEXT_SIZE);
      if (includeAppeal) { appealLines.splice(0, appealLines.length, ...historyLines);commentLines.length = 0; }
      else commentLines.push(...historyLines);
    }

    let commentIndex = 0;
    let appealIndex = 0;
    let firstChunk = true;

    while (firstChunk || commentIndex < commentLines.length || appealIndex < appealLines.length) {
      const nextHeight = Math.max(baseRowH,
        commentLines[commentIndex] ? richLineHeight(commentLines[commentIndex], SMALL_BODY_TEXT_SIZE, TOPIC_BODY_LINE_SPACING) + TOPIC_ROW_PAD_Y : 0,
        appealLines[appealIndex] ? richLineHeight(appealLines[appealIndex], SMALL_BODY_TEXT_SIZE, TOPIC_BODY_LINE_SPACING) + TOPIC_ROW_PAD_Y : 0);
      if (bottom - y < nextHeight) newTopicPage();

      const availableH = Math.max(baseRowH, bottom - y);
      const commentFit = fitRichLines(commentLines, commentIndex, availableH, SMALL_BODY_TEXT_SIZE, TOPIC_BODY_LINE_SPACING, TOPIC_ROW_PAD_Y);
      const appealFit = fitRichLines(appealLines, appealIndex, availableH, SMALL_BODY_TEXT_SIZE, TOPIC_BODY_LINE_SPACING, TOPIC_ROW_PAD_Y);
      const commentChunk = commentLines.slice(commentIndex, commentIndex + commentFit);
      const appealChunk = includeAppeal ? appealLines.slice(appealIndex, appealIndex + appealFit) : [];
      const visibleComment = commentChunk.length > 0 ? commentChunk : [[{ text: " " }]];
      const visibleAppeal = includeAppeal ? (appealChunk.length > 0 ? appealChunk : [[{ text: " " }]]) : [];
      const descriptionText = firstChunk ? description : "ต่อจากหน้าก่อน";
      const descriptionChunkLines = firstChunk ? descriptionLines : splitTextLines(descriptionText, wOf(1), BODY_TEXT_SIZE);
      const rowH = Math.min(
        bottom - y,
        Math.max(
          baseRowH,
          TOPIC_ROW_PAD_Y + descriptionChunkLines.length * lineHeight(BODY_TEXT_SIZE, BODY_LINE_SPACING),
          TOPIC_ROW_PAD_Y + richLinesHeight(visibleComment, SMALL_BODY_TEXT_SIZE, TOPIC_BODY_LINE_SPACING),
          includeAppeal ? TOPIC_ROW_PAD_Y + richLinesHeight(visibleAppeal, SMALL_BODY_TEXT_SIZE, TOPIC_BODY_LINE_SPACING) : 0
        )
      );
      const shortDescription = descriptionChunkLines.length <= 2;

      cell(0, y, 1, rowH, firstChunk ? active.code || topic.code || "-" : `${active.code || topic.code || "-"}\n(cont.)`, WHITE, {
        bold: true,
        size: 6.8,
        align: "center",
        valign: "middle",
        maxLines: 2,
      });
      cell(1, y, 1, rowH, descriptionText, WHITE, {
        size: BODY_TEXT_SIZE,
        align: "center",
        valign: shortDescription ? "middle" : "top",
        maxLines: Math.max(1, descriptionChunkLines.length),
        leading: BODY_LINE_SPACING,
      });
      cell(2, y, 1, rowH, firstChunk ? score.toFixed(0) : "", WHITE, { size: 6.8, align: "center", valign: "middle" });
      cell(3, y, 1, rowH, firstChunk ? max.toFixed(0) : "", SCORE_GREY, { size: 6.8, align: "center", valign: "middle" });
      cell(4, y, 1, rowH, firstChunk ? formatPct(pct) : "", pctFill(pct), { size: 6.8, align: "center", valign: "middle" });
      cell(5, y, 1, rowH, firstChunk ? statusByPct(pct) : "", WHITE, { size: 6.4, align: "center", valign: "middle", maxLines: 2 });

      drawRichTextCell(6, y, 1, rowH, visibleComment, WHITE, SMALL_BODY_TEXT_SIZE, TOPIC_BODY_LINE_SPACING, "middle");

      if (includeAppeal) {
        drawRichTextCell(7, y, 1, rowH, visibleAppeal, WHITE, SMALL_BODY_TEXT_SIZE, TOPIC_BODY_LINE_SPACING, "middle");
      }

      y += rowH;
      commentIndex += commentChunk.length;
      appealIndex += appealChunk.length;
      firstChunk = false;

      if (commentIndex < commentLines.length || appealIndex < appealLines.length) newTopicPage();
    }
  });

  // Display appeal evidence for Approved, Rejected and Partially Approved
  // without changing the original topic table or its QA assessment.
  const appealEvidenceByTopic = new Map<string, any>();
  for (const source of caseItem.appealActionHistory?.length ? [] : [
    ...(Array.isArray(caseItem.appealReviewedTopics) ? caseItem.appealReviewedTopics : []),
    ...(Array.isArray(caseItem.topics) ? caseItem.topics : []),
  ]) {
    const code = String(source?.code || "").trim();
    if (code && !appealEvidenceByTopic.has(code) && ((Array.isArray(source?.evidenceImages) && source.evidenceImages.length) || (Array.isArray(source?.qaEvidenceImages) && source.qaEvidenceImages.length))) {
      appealEvidenceByTopic.set(code, source);
    }
  }

  if (appealEvidenceByTopic.size > 0) {
    setWidths(topWidths);
    if (bottom - y < 18) {
      doc.addPage();
      y = top;
    }
    y += 3;
    purpleRow(y, 7, "Appeal Reason & Evidence Images");
    y += 10;

    const orderedEvidenceTopics = [...appealEvidenceByTopic.values()].sort((a, b) =>
      String(a.code).localeCompare(String(b.code), undefined, { numeric: true })
    );
    for (const evidenceTopic of orderedEvidenceTopics) {
      if (bottom - y < 22) {
        doc.addPage();
        y = top;
      }
      purpleRow(y, 7, `Topic ${safeText(evidenceTopic.code)} - ${safeText(evidenceTopic.label)}`);
      y += 9;
      drawWideRichTextRow({
        labelText: "Appeal Reason",
        text: evidenceTopic.appealReason || "ไม่พบ Appeal Reason",
        size: BODY_TEXT_SIZE,
        leading: BODY_LINE_SPACING,
        minH: 10,
        padY: 4,
      });
      y += 2;

      const images = evidenceTopic.evidenceImages as any[];
      for (let index = 0; index < images.length; index += 1) {
        const evidence = images[index];
        let jpegData = "";
        let loadError = "";
        try {
          jpegData = await loadAppealEvidenceJpeg(evidence);
        } catch (error) {
          loadError = error instanceof Error ? error.message : "Image unavailable";
          console.warn("Cannot embed appeal evidence in PDF:", evidence?.id, error);
        }

        const originalW = Math.max(1, num(evidence?.width, 1));
        const originalH = Math.max(1, num(evidence?.height, 1));
        const availableW = fullW - 12;
        const imageWidth = jpegData ? Math.min(availableW, 138 * originalW / originalH) : 0;
        const imageHeight = jpegData ? imageWidth * originalH / originalW : 0;
        const rowHeight = jpegData ? imageHeight + 12 : 23;

        if (bottom - y < rowHeight + 2) {
          doc.addPage();
          y = top;
        }
        rect(left, y, fullW, rowHeight, WHITE);
        const title = appealEvidenceDisplayName(
          String(caseItem.caseId || ""),
          appealEvidenceStartIndex(orderedEvidenceTopics, String(evidenceTopic.code)) + index + 1
        ) || safeText(evidence?.name, "image.jpg");
        writeText(title, left + 3, y + 1, fullW - 6, 7, {
          size: BODY_TEXT_SIZE,
          bold: true,
          maxLines: 1,
        });
        if (jpegData) {
          const imageX = left + (fullW - imageWidth) / 2;
          doc.addImage(jpegData, "JPEG", imageX, y + 9, imageWidth, imageHeight);
          if (!evidence.watermarked) paintPdfEvidenceWatermark(doc, imageX, y + 9, imageWidth, imageHeight, String(caseItem.caseId || ""), originalW);
        } else {
          writeText(`Unable to load attached image: ${loadError}`, left + 3, y + 9, fullW - 6, 12, {
            size: BODY_TEXT_SIZE,
            color: [180, 35, 35],
          });
        }
        y += rowHeight + 3;
      }
      const qaPhotos = Array.isArray(evidenceTopic.qaEvidenceImages) ? evidenceTopic.qaEvidenceImages as any[] : [];
      if (qaPhotos.length) {
        drawWideRichTextRow({
          labelText: String(evidenceTopic.decision || caseItem.appealStatus) === "Rejected" ? "Reject Reason" : "Revised Comment",
          text: evidenceTopic.comment || "QA review evidence",
          size: BODY_TEXT_SIZE,
          leading: BODY_LINE_SPACING,
          minH: 10,
          padY: 4,
        });
        y += 3;
        const agentImageCount = orderedEvidenceTopics.reduce((total, row) =>
          total + (Array.isArray(row.evidenceImages) ? row.evidenceImages.length : 0), 0
        );
        for (let imageIndex = 0; imageIndex < qaPhotos.length; imageIndex++) {
          const photo = qaPhotos[imageIndex];
          let encodedImage = "";
          let imageError = "";
          try {
            encodedImage = await loadAppealEvidenceJpeg(photo);
          } catch (error) {
            imageError = error instanceof Error ? error.message : "Image unavailable";
            console.warn("Cannot embed QA appeal evidence in PDF", error);
          }
          const w = Math.max(1, num(photo?.width, 1));
          const h = Math.max(1, num(photo?.height, 1));
          const scale = Math.min((fullW - 12) / w, 140 / h);
          const imageWidth = encodedImage ? w * scale : 0;
          const imageHeight = encodedImage ? h * scale : 0;
          const blockHeight = encodedImage ? imageHeight + 13 : 23;
          if (bottom - y < blockHeight + 3) {
            doc.addPage();
            y = top;
          }
          rect(left, y, fullW, blockHeight, WHITE);
          const fileLabel = appealEvidenceDisplayName(
            String(caseItem.caseId || ""),
            agentImageCount + appealEvidenceStartIndex(
              orderedEvidenceTopics.map(row => ({ code: row.code, evidenceImages: row.qaEvidenceImages || [] })),
              String(evidenceTopic.code)
            ) + imageIndex + 1
          ) || safeText(photo?.name, "qa-evidence.jpg");
          writeText("QA Evidence - " + fileLabel, left + 3, y + 1, fullW - 6, 7, {
            size: BODY_TEXT_SIZE,
            bold: true,
            maxLines: 1,
          });
          if (encodedImage) {
            doc.addImage(encodedImage, "JPEG", left + (fullW - imageWidth) / 2, y + 9, imageWidth, imageHeight);
            if (!photo.watermarked) paintPdfEvidenceWatermark(doc, left + (fullW - imageWidth) / 2, y + 9, imageWidth, imageHeight, String(caseItem.caseId || ""), w);
          } else {
            writeText("Unable to load QA evidence: " + imageError, left + 3, y + 9, fullW - 6, 12, {
              size: BODY_TEXT_SIZE,
              color: [180, 35, 35],
            });
          }
          y += blockHeight + 3;
        }
      }
      y += 2;
    }
  }

  // Evidence stays available without repeating the appeal text outside its topic.
  const actionEvidence = appealActionPdfEvidence(caseItem.appealActionHistory || []);
  if (actionEvidence.length) setWidths(topWidths);
  for (const { photo, label } of actionEvidence) {
    let encoded = "";
    try { encoded = await loadAppealEvidenceJpeg(photo); } catch (error) { console.warn("Cannot embed appeal Action evidence", error); }
    const w = Math.max(1, num(photo?.width, 1));
    const h = Math.max(1, num(photo?.height, 1));
    const scale = Math.min((fullW - 12) / w, 140 / h);
    const imageW = encoded ? w * scale : 0;
    const imageH = encoded ? h * scale : 0;
    const blockH = encoded ? imageH + 13 : 23;
    if (bottom - y < blockH + 3) { doc.addPage(); y = top; }
    rect(left, y, fullW, blockH, WHITE);
    writeText(label, left + 3, y + 1, fullW - 6, 7, { size: BODY_TEXT_SIZE, bold: true, maxLines: 2 });
    if (encoded) {
      doc.addImage(encoded, "JPEG", left + (fullW - imageW) / 2, y + 9, imageW, imageH);
      if (!photo.watermarked) paintPdfEvidenceWatermark(doc, left + (fullW - imageW) / 2, y + 9, imageW, imageH, String(caseItem.caseId || ""), w);
    }
    else writeText("Unable to load attached image", left + 3, y + 9, fullW - 6, 12, { size: BODY_TEXT_SIZE, color: [180, 35, 35] });
    y += blockH + 3;
  }

  if (recoveryCopy) {
    const totalPages = doc.getNumberOfPages();
    for (let page = 1; page <= totalPages; page++) {
      doc.setPage(page);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.setTextColor(160, 45, 30);
      doc.text("RECOVERY COPY - NOT VERIFIED LIVE", doc.internal.pageSize.getWidth() / 2, 4.5, { align: "center" });
    }
    doc.setTextColor(0, 0, 0);
  }

  return {
    blob: doc.output("blob"),
    fileName: includeAppeal ? `${safeCaseId}_case_detail_appeal_report.pdf` : `${safeCaseId}_Original_QA_Report.pdf`,
    title,
    fileSuffix,
  };
}
