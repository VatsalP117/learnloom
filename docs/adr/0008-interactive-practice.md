# ADR-0008: Interactive practice is its own module

Status: accepted
Date: 2026-12-26

## Context

The [relaunch](../relaunch/README.md) replaces long lessons with a loop in which
a learner answers first and Learnloom finds the one thing that is wrong. A
learner is waiting on screen for that answer. The existing model work runs in
the worker, takes minutes, and is tuned for long documents.

A wrong diagnosis is worse than no diagnosis, so the result must be checkable
and the system must be able to say it is not sure.

## Decision

- `internal/practice` owns skill packs, diagnosis and its evaluation. It depends
  on the `Completer` interface in `internal/dossier`, not on a provider, HTTP or
  Postgres.
- Diagnosis runs inside the request in the web role, with a short deadline. HTTP
  handlers call the practice module and never call a model directly.
- One question works without an account. `POST /api/try` is the only write on the
  apex host. It accepts the apex origin only, sets no cookie, and has a limit per
  address and one for everyone. The browser holds a random code and we store its
  hash, so only that browser can move the answer into an account.
- Two graders look at each answer separately. One checks it against the case's
  short list of essentials. The other looks for known misconceptions. A third
  call happens only when the two conflict.
- Code, not the model, decides the outcome. Every claim about an answer must
  quote it, and a quote that is not in the answer is rejected.
- The outcomes are solved, missed, incomplete, unsure and no attempt.
  "Incomplete" leads to a follow-up question, not a failure.
- Repairs are written and sourced in the skill pack. The model chooses which one
  applies; it does not write teaching text in this phase.
- Packs are versioned files embedded in the binary and validated at load.

## Consequences

- Most answers cost two short model calls that run at the same time.
- Provider failure becomes "unsure", and the learner's answer is kept.
- A mistake outside the known list can be found but not named. It is reported as
  incomplete with the missing essential, and recurring ones are added to the
  pack.
- Any-topic learning needs generated packs, which is separate later work.

## Rejected

- **One call that returns a verdict and an explanation.** It gives no signal for
  when to distrust it.
- **Running diagnosis in the worker queue.** The learner is waiting, and Issue
  Claims are designed for long, retryable work.
- **Comparing answers to a reference by similarity.** A wrong answer can use
  almost the same words as a right one.
