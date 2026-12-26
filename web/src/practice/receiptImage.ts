import { formatDay, formatMinutes, localDay, receiptTitle, weavesOf } from "./clothData";
import { paint } from "./paint";
import type { Receipt } from "./types";

const WIDTH = 1200;
const MARGIN = 80;

/** Breaks text into lines that fit, and ends the last allowed line with "…". */
export function wrapText(
  text: string,
  maxWidth: number,
  maxLines: number,
  measure: (line: string) => number,
) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (let index = 0; index < words.length; index++) {
    const longer = line ? `${line} ${words[index]}` : words[index];
    if (!line || measure(longer) <= maxWidth) {
      line = longer;
      continue;
    }
    if (lines.length === maxLines - 1) {
      while (line && measure(`${line}…`) > maxWidth) line = line.slice(0, -1).trimEnd();
      return [...lines, `${line}…`];
    }
    lines.push(line);
    line = words[index];
  }
  return line ? [...lines, line] : lines;
}

/** Draws the receipt on this device and downloads it. Nothing is sent. */
export async function saveReceiptImage(receipt: Receipt, withAnswers: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH;
  canvas.height = withAnswers ? 1200 : 760;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas is unavailable");
  const family = '"Geist Variable", system-ui, sans-serif';
  await Promise.all([`400 72px ${family}`, `500 30px ${family}`].map((font) => document.fonts.load(font)));

  context.fillStyle = "#eef1f4";
  context.fillRect(0, 0, canvas.width, canvas.height);
  let y = MARGIN;
  const write = (
    text: string,
    { size, color = "#1d2460", weight = 400, x = MARGIN, width = WIDTH - 2 * MARGIN, lines = 3, leading = 1.3, spacing = -0.02 }: {
      size: number; color?: string; weight?: number; x?: number; width?: number;
      lines?: number; leading?: number; spacing?: number;
    },
  ) => {
    context.font = `${weight} ${size}px ${family}`;
    context.letterSpacing = `${size * spacing}px`;
    context.fillStyle = color;
    for (const line of wrapText(text, width, lines, (value) => context.measureText(value).width)) {
      y += size * leading;
      context.fillText(line, x, y);
    }
  };

  write(receiptTitle(receipt.first.result), { size: 78, leading: 1.05, spacing: -0.045 });
  y += 24;
  write(receipt.skill.name, { size: 34, color: "#5a6090" });
  if (withAnswers) {
    const top = y + 52;
    const width = (WIDTH - 2 * MARGIN - 80) / 2;
    [receipt.first, receipt.last].forEach((side, index) => {
      y = top;
      const x = MARGIN + index * (width + 80);
      write(formatDay(localDay(side.answeredAt)), { size: 24, color: "#5a6090", x, width, lines: 1 });
      y += 14;
      write(side.answer ? `“${side.answer}”` : "No idea.", { size: 34, x, width, lines: 9, leading: 1.35 });
    });
  }

  const strip = document.createElement("canvas");
  const height = 170;
  paint(strip, [weavesOf(receipt)], 14, { width: WIDTH, height, density: 1 });
  context.drawImage(strip, 0, canvas.height - height);
  y = canvas.height - height - 88;
  write(
    `${formatMinutes(receipt.activeSeconds)} of work in ${receipt.sessions} sessions. Checked a month later.`,
    { size: 28, color: "#5a6090", lines: 1 },
  );
  context.textAlign = "right";
  y -= 28 * 1.3;
  write("learnloom.blog", { size: 28, weight: 500, x: WIDTH - MARGIN, lines: 1 });

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error("no image"))), "image/png");
  });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `learnloom-${receipt.skill.id}.png`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
