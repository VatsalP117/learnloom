import { useCallback, useEffect, useState } from "react";
import { apiJSON } from "../api";
import Cloth from "./Cloth";
import { clothRows, formatAgo, formatWhen } from "./clothData";
import { Bar, MainNav, Problem } from "./PracticeApp";
import { openSession } from "./SessionPage";
import { heldStage, type PracticeNext, type PracticeOverview } from "./types";

export default function PracticeHome({ go }: { go: (path: string) => void }) {
  const [overview, setOverview] = useState<PracticeOverview | null>(null);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);

  const load = useCallback((signal?: AbortSignal) => {
    apiJSON<PracticeOverview>("/api/practice", { signal })
      .then((body) => { setOverview(body); setError(""); })
      .catch((cause: Error) => {
        if (cause.name !== "AbortError") setError(cause.message);
      });
  }, []);
  useEffect(() => {
    document.title = "Today | Learnloom";
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const start = async (skillId: string) => {
    if (starting) return;
    setStarting(true);
    try {
      const session = await openSession(skillId);
      go(`/practice/${session.id}`);
    } catch (cause) {
      setError((cause as Error).message);
      setStarting(false);
    }
  };

  return (
    <>
      <Bar><MainNav /></Bar>
      <main className="loom-main">
        {error ? (
          <Problem title="We could not open your practice." message={error} onRetry={() => { setError(""); load(); }} />
        ) : !overview ? (
          <p className="loom-quiet" role="status">Opening your practice…</p>
        ) : (
          <HomeBody
            overview={overview}
            asked={new URLSearchParams(window.location.search).get("skill") ?? ""}
            starting={starting}
            onStart={(skillId) => void start(skillId)}
          />
        )}
      </main>
    </>
  );
}

/**
 * A return email links to one skill. Show that one if it is still due, so the
 * page matches the question in the email.
 */
export function chooseNext(overview: PracticeOverview, asked: string, now = new Date()): PracticeNext | null {
  const due = overview.returns.find(({ skillId, dueAt }) =>
    skillId === asked && dueAt !== null && new Date(dueAt) <= now);
  const skill = overview.skills.find(({ id }) => id === asked);
  if (!due || !skill || overview.next?.skill.id === asked) return overview.next;
  const seen = overview.results.filter(({ skillId }) => skillId === asked);
  return { sessionId: "", skill, stage: due.stage, lastSeenAt: seen[seen.length - 1]?.completedAt ?? null };
}

export function HomeBody({
  overview,
  asked = "",
  starting,
  onStart,
}: {
  overview: PracticeOverview;
  asked?: string;
  starting: boolean;
  onStart: (skillId: string) => void;
}) {
  const next = chooseNext(overview, asked);
  const { results, skills, returns } = overview;
  return (
    <>
      <section className="loom-next">
        {next ? (
          <>
            <Task next={next} isNew={results.length === 0} />
            <button className="loom-button" type="button" onClick={() => onStart(next.skill.id)} disabled={starting}>
              {starting ? "Opening…"
                : next.sessionId ? "Continue"
                  : next.stage > 0 ? "Answer from memory"
                    : results.length ? `Start ${next.skill.name}` : "Show me a problem"}
            </button>
          </>
        ) : (
          <Rest overview={overview} />
        )}
      </section>
      <section aria-labelledby="cloth-title">
        <h2 id="cloth-title">{overview.subject}</h2>
        <p className="loom-lede loom-small">
          Each column is a skill and each row is a day you practised. It is woven <b>only from your own answers</b>.
        </p>
        <Cloth skills={skills} rows={clothRows(skills, results)} />
        {returns.length ? (
          <>
            <h2 className="loom-returns-title">What comes back</h2>
            <ul className="loom-returns">
              {skills.map((skill) => {
                const planned = returns.find(({ skillId }) => skillId === skill.id);
                if (!planned) return null;
                return (
                  <li key={skill.id}>
                    <b>{skill.name}</b>
                    {planned.stage === heldStage
                      ? <a href={`/practice/receipt/${skill.id}`}>Kept for a month. See the receipt</a>
                      : <span className="loom-mono">{planned.dueAt ? formatWhen(planned.dueAt) : "no new problems left"}</span>}
                  </li>
                );
              })}
            </ul>
          </>
        ) : null}
        {overview.reviewed ? null : (
          <p className="loom-note">These questions were written with AI and an expert has not checked them yet. If one looks wrong, say so with “I disagree”.</p>
        )}
      </section>
    </>
  );
}

function Task({ next, isNew }: { next: PracticeNext; isNew: boolean }) {
  if (next.stage > 0) {
    return (
      <div>
        <h1>Do you still have it?</h1>
        <p className="loom-lede">
          <b>{next.skill.name}</b>{next.lastSeenAt ? `, last seen ${formatAgo(next.lastSeenAt)}` : ""}. <b>One new problem</b>, from memory.
        </p>
      </div>
    );
  }
  if (next.sessionId) {
    return (
      <div>
        <h1>Pick up where you stopped.</h1>
        <p className="loom-lede">You are part way through <b>{next.skill.name}</b>.</p>
      </div>
    );
  }
  return isNew ? (
    <div>
      <h1>Answer first. We teach only what you need.</h1>
      <p className="loom-lede">You get a real problem and answer <b>in your own words</b>. We mark the phrase where your reasoning breaks, fix <b>only that</b>, and give you a new problem to try it on.</p>
    </div>
  ) : (
    <div>
      <h1>Ready for the next one?</h1>
      <p className="loom-lede">Next is <b>{next.skill.name}</b>. A session is <b>two or three short answers</b>.</p>
    </div>
  );
}

function Rest({ overview }: { overview: PracticeOverview }) {
  const soonest = overview.returns
    .filter((item): item is typeof item & { dueAt: string } => item.dueAt !== null)
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
  const skill = overview.skills.find(({ id }) => id === soonest?.skillId);
  return (
    <div>
      <h1>Nothing to do today.</h1>
      <p className="loom-lede">
        {soonest && skill
          ? <><b>{skill.name}</b> comes back <b>{formatWhen(soonest.dueAt)}</b>. The wait is what makes the test worth something.</>
          : <>You have been through <b>every skill</b> in this subject.</>}
      </p>
    </div>
  );
}
