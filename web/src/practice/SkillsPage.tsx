import { useEffect, useState } from "react";
import { apiJSON } from "../api";
import { Bar, MainNav } from "./Bar";
import { ClothCanvas } from "./Cloth";
import { formatWhen, weaveLabels, type Weave } from "./clothData";
import { Problem } from "./PracticeApp";
import { heldStage, type PracticeOverview, type Skill } from "./types";

export default function SkillsPage() {
  const [overview, setOverview] = useState<PracticeOverview | null>(null);
  const [error, setError] = useState("");
  const [tries, setTries] = useState(0);
  useEffect(() => {
    document.title = "Skills | Learnloom";
    const controller = new AbortController();
    apiJSON<PracticeOverview>("/api/practice", { signal: controller.signal })
      .then((body) => { setOverview(body); setError(""); })
      .catch((cause: Error) => { if (cause.name !== "AbortError") setError(cause.message); });
    return () => controller.abort();
  }, [tries]);
  return (
    <>
      <Bar><MainNav active="Skills" /></Bar>
      <main className="loom-main loom-page">
        {error ? <Problem title="We could not open your skills." message={error} onRetry={() => setTries(tries + 1)} />
          : overview ? <SkillsBody overview={overview} />
            : <p className="loom-quiet" role="status">Opening your skills…</p>}
      </main>
    </>
  );
}

export function SkillsBody({ overview, now = new Date() }: { overview: PracticeOverview; now?: Date }) {
  const kept = overview.returns.filter(({ stage }) => stage === heldStage).length;
  return (
    <>
      <h1>{overview.subject}</h1>
      <p className="loom-lede">
        {kept ? <><b>{kept} of {overview.skills.length}</b> kept for a month.</> : <>{overview.skills.length} skills.</>}
        {" "}This is the <b>only subject with practice</b> so far. You can get <a href="/reading">reading</a> on others.
      </p>
      <ul className="loom-rows">
        {overview.skills.map((skill) => <SkillRow key={skill.id} skill={skill} overview={overview} now={now} />)}
      </ul>
    </>
  );
}

function SkillRow({ skill, overview, now }: { skill: Skill; overview: PracticeOverview; now: Date }) {
  const results = overview.results.filter(({ skillId }) => skillId === skill.id);
  const judged = results.filter(({ result }) => result !== "unjudged");
  const last: Weave = judged.length ? judged[judged.length - 1].result as Weave : "bare";
  const planned = overview.returns.find(({ skillId }) => skillId === skill.id);
  const open = overview.next?.skill.id === skill.id && overview.next.sessionId !== "";
  const due = Boolean(planned?.dueAt && new Date(planned.dueAt) <= now);
  let action = null;
  if (planned?.stage === heldStage) action = <a className="loom-link" href={`/practice/receipt/${skill.id}`}>See the receipt</a>;
  else if (open) action = <a className="loom-link" href={`/practice/${overview.next?.sessionId}`}>Continue</a>;
  else if (due) action = <a className="loom-link" href={`/?skill=${skill.id}`}>Answer from memory</a>;
  else if (planned) action = <span className="loom-mono">{planned.dueAt ? `Back ${formatWhen(planned.dueAt, now)}` : "No new problems left"}</span>;
  return (
    <li>
      <ClothCanvas rows={[[last]]} height={44} thread={7} />
      <div>
        <h2>{skill.name}</h2>
        <p>{planned?.stage === heldStage ? "Kept for a month" : judged.length ? weaveLabels[last] : results.length ? "Not judged yet" : "Not tested"}</p>
      </div>
      {action}
    </li>
  );
}
