import { useEffect, useState } from "react";
import LearningShell, { AtelierError, AtelierLoading, formatShortDate } from "../LearningShell";
import { lessonState } from "../learningState";
import type { Issue, Newsletter } from "../types";
import { type LibraryFilter, useLibrary } from "../useLibrary";
import { useWorkspace } from "../useWorkspace";

const filters: [LibraryFilter, string][] = [
  ["all", "All"], ["unread", "Not read"], ["in-progress", "Started"], ["completed", "Finished"],
];

type StateFor = (issueId: string) => { progress: number; completed: boolean };

/** The newest lesson the reader started, or else the newest one not finished. */
export function lessonToOpen(lessons: Issue[], stateFor: StateFor = lessonState): Issue | undefined {
  const unfinished = lessons.filter(({ id, status }) => status === "generated" && !stateFor(id).completed);
  return unfinished.find(({ id }) => stateFor(id).progress > 0) ?? unfinished[0];
}

export function subjectSummary(subject: Newsletter, lessons: Issue[], stateFor: StateFor = lessonState) {
  const ready = lessons.filter(({ newsletterId, status }) => newsletterId === subject.id && status === "generated");
  const finished = ready.filter(({ id }) => stateFor(id).completed).length;
  const count = Math.max(ready.length, subject.generatedCount ?? 0);
  if (!count) return subject.active ? "The first lesson is being prepared" : "Paused";
  const read = `${count} lesson${count === 1 ? "" : "s"}${finished ? `, ${finished} finished` : ""}`;
  return subject.active ? read : `${read}. Paused`;
}

export default function ReadingPage() {
  const workspace = useWorkspace();
  const [, redraw] = useState(0);
  useEffect(() => {
    document.title = "Reading | Learnloom";
    const refresh = () => redraw((value) => value + 1);
    window.addEventListener("learnloom:state", refresh);
    return () => window.removeEventListener("learnloom:state", refresh);
  }, []);
  const { newsletters: subjects, lessons, reviews } = workspace;
  const current = lessonToOpen(lessons);
  const started = current ? Math.round(lessonState(current.id).progress) : 0;

  return (
    <LearningShell active="Reading">
      <section className="loom-page">
        <div className="loom-next">
          <div>
            {current ? (
              <>
                <p className="loom-quiet">{started > 0 ? `You are ${started}% through this one` : "Ready to read"}{current.newsletter ? `. ${current.newsletter.name}` : ""}.</p>
                <h1 className="loom-lesson-title">{current.title}</h1>
              </>
            ) : (
              <>
                <h1>Read about anything.</h1>
                <p className="loom-lede">Name a subject and we write <b>short lessons from sources you can check</b>. Reading is for looking things up. <a href="/">Practice</a> is how you keep them.</p>
              </>
            )}
          </div>
          {current
            ? <a className="loom-button" href={`/issues/${encodeURIComponent(current.id)}`}>{started > 0 ? "Carry on" : "Read it"}</a>
            : !workspace.loading && !subjects.length ? <a className="loom-button" href="/newsletters/new">Add a subject</a> : null}
        </div>

        {workspace.loading ? <AtelierLoading label="Opening your reading…" /> : null}
        {workspace.error ? <AtelierError message={workspace.error} onRetry={workspace.reload} /> : null}

        {subjects.length ? (
          <section>
            <div className="loom-spread loom-heading">
              <h2>Your subjects</h2>
              <a className="loom-link" href="/newsletters/new">Add a subject</a>
            </div>
            <ul className="loom-rows loom-rows-plain">
              {subjects.map((subject) => (
                <li key={subject.id}>
                  <div>
                    <h3><a href={`/newsletters/${encodeURIComponent(subject.id)}`}>{subject.name}</a></h3>
                    <p>{subjectSummary(subject, lessons)}</p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {reviews.length ? (
          <p className="loom-due">
            <a href="/review">{reviews.length} question{reviews.length === 1 ? "" : "s"} from your lessons</a> {reviews.length === 1 ? "is" : "are"} ready to answer from memory.
          </p>
        ) : null}

        {subjects.length ? <Lessons /> : null}
      </section>
    </LearningShell>
  );
}

function Lessons() {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<LibraryFilter>("all");
  const library = useLibrary(query, filter);
  return (
    <section className="loom-lessons">
      <div className="loom-spread loom-heading">
        <h2>Lessons</h2>
        <input
          className="loom-search"
          type="search"
          aria-label="Search lessons, sources and questions"
          placeholder="Search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      <fieldset className="loom-sure">
        <legend className="sr-only">Show</legend>
        {filters.map(([value, label]) => (
          <label key={value}>
            <input type="radio" name="filter" checked={filter === value} onChange={() => setFilter(value)} />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {library.error ? <AtelierError message={library.error} onRetry={library.reload} /> : null}
      {!library.loading && !library.error && !library.lessons.length ? <p className="loom-quiet loom-empty">No lessons here.</p> : null}
      <ul className="loom-rows loom-rows-plain" aria-busy={library.loading}>
        {library.lessons.map((lesson) => (
          <li key={lesson.id}>
            <div>
              <h3><a href={`/issues/${encodeURIComponent(lesson.id)}`}>{lesson.title}</a></h3>
              <p>{lesson.newsletter.name}. {lesson.newsletter.lessonMinutes} minutes</p>
            </div>
            <span className="loom-mono">{formatShortDate(lesson.createdAt)}</span>
          </li>
        ))}
      </ul>
      {library.hasMore ? (
        <button className="loom-link" type="button" disabled={library.loadingMore} onClick={() => void library.loadMore()}>
          {library.loadingMore ? "Loading…" : "Show older lessons"}
        </button>
      ) : null}
    </section>
  );
}
