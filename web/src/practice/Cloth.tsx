import { useEffect, useRef } from "react";
import { formatDay, weaveLabels, type ClothRow, type Weave } from "./clothData";
import { paint } from "./paint";
import type { Skill } from "./types";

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
    const draw = () => paint(canvas, JSON.parse(key) as Weave[][], thread, {
      width: canvas.clientWidth,
      height: canvas.clientHeight,
      density: Math.min(window.devicePixelRatio || 1, 3),
    });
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
