import { useEffect, useRef } from "react";
import { formatDay, weaveLabels, type ClothRow, type Weave } from "./clothData";
import type { Skill } from "./types";

const INK = "#1d2460";
const LOOSE = "#6d76ae";
const PALE = "#c3cadd";
const WARP = "#aab2cc";
const MADDER = "#c8323c";
const WELD = "#f2b705";

function paint(canvas: HTMLCanvasElement, rows: Weave[][], thread: number) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const context = canvas.getContext("2d");
  if (!context || !width || !height || !rows.length) return;
  const density = Math.min(window.devicePixelRatio || 1, 3);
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

/** Woven squares only. The caller must say the same thing in text nearby. */
export function ClothCanvas({
  rows,
  height,
  thread = 8,
}: {
  rows: Weave[][];
  height: number;
  thread?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const key = JSON.stringify(rows);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => paint(canvas, JSON.parse(key) as Weave[][], thread);
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    draw();
    return () => observer.disconnect();
  }, [key, thread]);
  return <canvas ref={canvasRef} className="loom-canvas" style={{ height }} aria-hidden="true" />;
}

export default function Cloth({ skills, rows }: { skills: Skill[]; rows: ClothRow[] }) {
  const bare: Weave[] = skills.map(() => "bare");
  // An empty row at the end is the next day's place on the loom.
  const woven = [...rows.map((row) => row.cells), bare];
  return (
    <figure className="loom-cloth">
      <div
        className="loom-cloth-skills"
        style={{ gridTemplateColumns: `repeat(${skills.length}, minmax(0, 1fr))` }}
        aria-hidden="true"
      >
        {skills.map((skill) => <span key={skill.id}>{skill.name}</span>)}
      </div>
      <ClothCanvas rows={woven} height={Math.max(180, woven.length * 72)} />
      <figcaption>
        <ul className="loom-key" aria-hidden="true">
          {(Object.keys(weaveLabels) as Weave[]).map((weave) => (
            <li key={weave}><ClothCanvas rows={[[weave]]} height={22} thread={5.5} />{weaveLabels[weave]}</li>
          ))}
        </ul>
        <details>
          <summary>Read the cloth as a table</summary>
          <div className="loom-table" role="region" aria-label="Results by day" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th scope="col">Skill</th>
                  {rows.map((row) => <th scope="col" key={row.day}>{formatDay(row.day)}</th>)}
                  {rows.length === 0 ? <th scope="col">Result</th> : null}
                </tr>
              </thead>
              <tbody>
                {skills.map((skill, column) => (
                  <tr key={skill.id}>
                    <th scope="row">{skill.name}</th>
                    {rows.map((row) => <td key={row.day}>{weaveLabels[row.cells[column]]}</td>)}
                    {rows.length === 0 ? <td>{weaveLabels.bare}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </figcaption>
    </figure>
  );
}
