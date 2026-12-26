import type { Weave } from "./clothData";

const INK = "#1d2460";
const LOOSE = "#6d76ae";
const PALE = "#c3cadd";
const WARP = "#aab2cc";
const MADDER = "#c8323c";
const WELD = "#f2b705";

/** Draws woven squares. Rows are days and columns are skills. */
export function paint(
  canvas: HTMLCanvasElement,
  rows: Weave[][],
  thread: number,
  { width, height, density }: { width: number; height: number; density: number },
) {
  const context = canvas.getContext("2d");
  if (!context || !width || !height || !rows.length) return;
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  context.scale(density, density);

  const columns = Math.ceil(width / thread);
  const lines = Math.ceil(height / thread);
  const at = (x: number, y: number) => {
    const row = rows[Math.min(rows.length - 1, Math.floor((y / lines) * rows.length))];
    return row[Math.min(row.length - 1, Math.floor((x / columns) * row.length))];
  };
  const fill = (color: string, x: number, y: number, w: number, h: number) => {
    context.fillStyle = color;
    context.fillRect(x, y, w, h);
  };

  for (let x = 0; x < columns; x++) {
    fill(WARP, (x + 0.36) * thread, 0, thread * 0.28, height);
  }
  for (let y = 0; y < lines; y++) {
    for (let x = 0; x < columns; x++) {
      const weave = at(x, y);
      const left = x * thread;
      const top = y * thread;
      if (weave === "unaided" || weave === "mended") {
        if ((x + y) % 4 < 3) fill(INK, left - 0.3, top + thread * 0.08, thread + 0.6, thread * 0.84);
        else fill(PALE, left + thread * 0.08, top - 0.3, thread * 0.84, thread + 0.6);
        if (weave === "mended" && y % 2 === 0 && x % 3 !== 2) {
          fill(WELD, left, top + thread * 0.2, thread + 0.4, thread * 0.6);
        }
      } else if (weave === "helped" && (x + y) % 2) {
        fill(LOOSE, left - 0.3, top + thread * 0.24, thread + 0.6, thread * 0.52);
      } else if (weave === "missed" && (x * 5 + y * 3) % 7 < 2) {
        fill(MADDER, left + thread * 0.1, top + thread * 0.36, thread * 0.8, thread * 0.28);
      }
    }
  }
}
