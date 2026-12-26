import { useCallback, useEffect, useState } from "react";
import { apiJSON } from "../api";
import { ClothCanvas } from "./Cloth";
import {
  confidenceWord, formatDay, formatMinutes, localDay, receiptTitle, splitQuote, weaveLabels, weavesOf,
} from "./clothData";
import { Bar, MainNav } from "./Bar";
import { Problem } from "./PracticeApp";
import { saveReceiptImage } from "./receiptImage";
import type { Receipt, ReceiptSide } from "./types";

export default function ReceiptPage({ skillId }: { skillId: string }) {
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [error, setError] = useState("");
  const load = useCallback((signal?: AbortSignal) => {
    apiJSON<Receipt>(`/api/practice/receipts/${skillId}`, { signal })
      .then((body) => { setReceipt(body); setError(""); })
      .catch((cause: Error) => {
        if (cause.name !== "AbortError") setError(cause.message);
      });
  }, [skillId]);
  useEffect(() => {
    document.title = "Receipt | Learnloom";
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  return (
    <>
      <Bar><MainNav active="Skills" /></Bar>
      <main className="loom-main loom-session">
        {error ? (
          <Problem title="There is no receipt here yet." message="You get one when you solve a skill with no help at day 30." onRetry={() => { setError(""); load(); }} />
        ) : !receipt ? (
          <p className="loom-quiet" role="status">Opening your receipt…</p>
        ) : <ReceiptBody receipt={receipt} />}
      </main>
    </>
  );
}

export function ReceiptBody({ receipt }: { receipt: Receipt }) {
  const [withAnswers, setWithAnswers] = useState(true);
  const [saveError, setSaveError] = useState("");
  const weaves = weavesOf(receipt);
  const save = async () => {
    setSaveError("");
    try {
      await saveReceiptImage(receipt, withAnswers);
    } catch {
      setSaveError("This browser could not make the image.");
    }
  };
  return (
    <article>
      <h1 className="loom-closing">{receiptTitle(receipt.first.result)}</h1>
      <p className="loom-lede"><b>{receipt.skill.name}</b>. {receipt.objective}</p>
      <div className="loom-cases loom-cases-two">
        <Side side={receipt.first} label="The first time" />
        <Side side={receipt.last} label="A new problem, from memory, no help" />
      </div>
      <ClothCanvas rows={[weaves]} height={88} />
      <p className="loom-quiet loom-hint">
        Every session on this skill, in order: {weaves.map((weave) => weaveLabels[weave].toLowerCase()).join("; ")}.
      </p>
      <p className="loom-lede">
        <b>{formatMinutes(receipt.activeSeconds)}</b> of work in total, over <b>{receipt.sessions} sessions</b>.
      </p>
      <section className="loom-share" aria-labelledby="share-title">
        <h2 id="share-title">Only you can see this page</h2>
        <p className="loom-quiet">If you want to share it, save it as an image. The image is made on your device and we do not keep a copy.</p>
        <label>
          <input type="checkbox" checked={withAnswers} onChange={(event) => setWithAnswers(event.target.checked)} />
          Include my answers
        </label>
        <button className="loom-button" type="button" onClick={() => void save()}>Save as an image</button>
        {saveError ? <p className="loom-error" role="alert">{saveError}</p> : null}
      </section>
    </article>
  );
}

function Side({ side, label }: { side: ReceiptSide; label: string }) {
  const [before, marked, after] = splitQuote(side.answer, side.quote);
  const sure = confidenceWord(side.confidence);
  return (
    <section>
      <p className="loom-mono">{formatDay(localDay(side.answeredAt))}{sure ? `, ${sure}` : ""}</p>
      <h2>{label}</h2>
      <p className="loom-soft">{side.prompt}</p>
      <p className="loom-words">
        {side.answer ? <>“{before}{marked ? <mark>{marked}</mark> : null}{after}”</> : "You said you had no idea."}
      </p>
    </section>
  );
}
