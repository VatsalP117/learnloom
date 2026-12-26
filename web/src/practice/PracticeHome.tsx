import { useCallback, useEffect, useState } from "react";
import { apiJSON } from "../api";
import Cloth from "./Cloth";
import { clothRows } from "./clothData";
import { Bar, Problem } from "./PracticeApp";
import type { PracticeOverview, PracticeSession } from "./types";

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
    document.title = "Practice | Learnloom";
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const start = async () => {
    if (starting) return;
    setStarting(true);
    try {
      const session = await apiJSON<PracticeSession>("/api/practice/sessions", {
        method: "POST",
        body: {},
      });
      go(`/practice/${session.id}`);
    } catch (cause) {
      setError((cause as Error).message);
      setStarting(false);
    }
  };

  return (
    <>
      <Bar>
        <nav aria-label="Main">
          <a href="/practice" aria-current="page">Practice</a>
          <a href="/">Reading</a>
        </nav>
      </Bar>
      <main className="loom-main">
        {error ? (
          <Problem title="We could not open your practice." message={error} onRetry={() => { setError(""); load(); }} />
        ) : !overview ? (
          <p className="loom-quiet" role="status">Opening your practice…</p>
        ) : (
          <HomeBody overview={overview} starting={starting} onStart={start} />
        )}
      </main>
    </>
  );
}

export function HomeBody({
  overview,
  starting,
  onStart,
}: {
  overview: PracticeOverview;
  starting: boolean;
  onStart: () => void;
}) {
  const { next, results, skills } = overview;
  return (
    <>
      <section className="loom-next">
        {next ? (
          <>
            <div>
              <h1>{next.sessionId ? "Pick up where you stopped." : results.length ? "Ready for the next one?" : "Answer first. We teach only what you need."}</h1>
              <p className="loom-lede">
                {next.sessionId
                  ? <>You are part way through <b>{next.skill.name}</b>.</>
                  : results.length
                    ? <>Next is <b>{next.skill.name}</b>. A session is <b>two or three short answers</b>.</>
                    : <>You get a real problem and answer <b>in your own words</b>. We mark the phrase where your reasoning breaks, fix <b>only that</b>, and give you a new problem to try it on.</>}
              </p>
            </div>
            <button className="loom-button" type="button" onClick={onStart} disabled={starting}>
              {starting ? "Opening…" : next.sessionId ? "Continue" : results.length ? `Start ${next.skill.name}` : "Show me a problem"}
            </button>
          </>
        ) : (
          <div>
            <h1>You have tried every skill here.</h1>
            <p className="loom-lede">Questions that test whether you <b>still know them</b> after a gap are what we build next.</p>
          </div>
        )}
      </section>
      <section aria-labelledby="cloth-title">
        <h2 id="cloth-title">{overview.subject}</h2>
        <p className="loom-lede loom-small">
          Each column is a skill and each row is a day you practised. It is woven <b>only from your own answers</b>.
        </p>
        <Cloth skills={skills} rows={clothRows(skills, results)} />
        {overview.reviewed ? null : (
          <p className="loom-note">These questions were written with AI and an expert has not checked them yet. If one looks wrong, say so with “I disagree”.</p>
        )}
      </section>
    </>
  );
}
