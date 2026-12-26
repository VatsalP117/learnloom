# Learnloom relaunch roadmap

Status: active. Started 26 December 2026.

This is the plan for turning Learnloom from a service that writes lessons into
one that finds what a learner has wrong, repairs only that, and checks a month
later that the repair held. It takes priority over
[the earlier product roadmap](../product-and-technical-roadmap.md) wherever the
two disagree.

Read with:

- [Product and evidence](product.md): positioning, the learning loop, the
  research behind it, and what we will not build.
- [Design direction](design.md): the cloth, type, color and screens.

## Decisions already made

1. Positioning: "Everything got faster. Except learning."
2. The core loop is **attempt, find the break, mend, new case, return cold**.
3. The number we own is **durable skills per hour**: skills missed at first,
   then solved unaided on an unseen case about 30 days later, divided by all
   active study time.
4. Light theme, Geist and Geist Mono, and the cloth as the visual record.
5. The first subject is judging A/B test results, with eight skills. Any-topic
   learning comes after the loop works on one subject.
6. The beta is free.
7. There are no real users until the relaunch is done, so old screens can be
   replaced outright.
8. We do not claim to make learning faster until our own experiment shows it.

## Order of work

The order follows risk. A wrong diagnosis destroys trust, so diagnosis is tested
before any screen depends on it. The return visit carries the promise, so it
comes before the marketing site. Any-topic generation is the hardest to grade
well, so it waits until we know what good looks like.

| Phase | Outcome | Status |
| --- | --- | --- |
| [1. Trustworthy diagnosis](#phase-1-trustworthy-diagnosis) | We can find the break in a written answer, and measure how often we are right | Built and measured, awaiting human review |
| [2. The first session](#phase-2-the-first-session) | A signed-in learner completes attempt, mend and new case | Built, awaiting five people |
| [3. The return](#phase-3-the-return) | Days 2, 7 and 30 work, ending in a receipt | Built, exit gate passed in tests |
| [4. The new face](#phase-4-the-new-face) | New landing page and app; the free beta opens | Built, ready to invite people |
| [5. Proof](#phase-5-proof) | A randomized test of whether the loop works | Not started |
| [6. Any topic](#phase-6-any-topic) | Learners bring their own subject | Not started |
| [7. Signature experiences](#phase-7-signature-experiences) | Wrong Twin, Read Only the Gap, Sabotaged Expert | Not started |
| [8. Long bets](#phase-8-long-bets) | The Long Case, competing explanations | Not started |

Update the status column and the checklists in the same change as the work.

## Phase 1: Trustworthy diagnosis

Goal: given a question and a free-text answer, name the one thing that is wrong,
quote the learner's words where it goes wrong, and say "not sure" when we are
not.

- [x] ADR for interactive practice as its own module, separate from the lesson
      worker.
- [x] A skill pack format: skills, known misconceptions, repairs with sources,
      and several cases per skill, each with its own rubric.
- [x] The first pack: eight skills for judging A/B test results.
- [x] A diagnosis engine with two independent gradings, a verified quote from
      the learner's answer, a deciding check when they conflict, and an "unsure"
      outcome when that does not settle it.
- [x] Protection against answers that try to instruct the grader.
- [x] A labeled set of realistic answers, and a report on accuracy, wrongful
      failures, wrongful passes, unsure rate and response time.
- [x] Remove the hard-coded "Learning rhythm" chart from the review page.
- [x] Run the report against the production model and record the result
      ([26 December 2026](../release-evidence/2026-12-26-diagnosis-accuracy.md),
      all measured gates passed).
- [ ] A person reviews the pack and the labels.

Exit gate, measured on the labeled set with the production model:

- At least 90% of decided verdicts match the label.
- At most 5% of correct answers are marked wrong. This is the most damaging
  error.
- At most 10% of wrong answers are marked correct.
- The right misconception is named in at least 80% of diagnosed answers.
- At most 15% of answers end as "unsure".
- Half of diagnoses finish within 5 seconds, and 95% within 12.

How to run it: [diagnosis evaluation](../lesson-evaluation/diagnosis.md).

If a gate fails, we change prompts, rubrics or model before starting Phase 2
screens. The thresholds do not move to fit the result.

## Phase 2: The first session

Goal: one complete 15-minute session in the new design.

- [x] Tables for enrolments, sessions, attempts, diagnoses and disagreements.
      Every query is scoped to the account. Attempts are append-only.
- [x] Record help level, confidence, whether the visit was cold, and active
      seconds from the first attempt. The headline number needs all of them.
- [x] API: start a session, submit an attempt, ask for a hint, dispute a
      diagnosis. Submissions are idempotent and rate limited per account.
- [x] Design foundations: Geist, color tokens, the cloth component with a text
      alternative.
- [x] Session screens: attempt, diagnosis, mend, new case, close.
- [x] "I have no idea" leads to a worked example, not a failure.
- [x] "I disagree" is available on every judgement and is stored for review.
- [x] Clear handling for a slow or failed model. The learner's answer is saved
      before we call the model.
- [ ] Watch five people use it (the exit gate).

Skill state is read from finished sessions instead of being stored twice. Phase 3
adds a table when it has something new to store, which is the next due date.

The session is at `/practice` in the signed-in app. The code is in
`internal/practice` and `web/src/practice`. Demo mode (`npm run demo`) has one
example skill with a scripted reading, not a model.

Exit gate: five people finish a session without help, and none reports a
diagnosis they consider unfair that we cannot explain.

## Phase 3: The return

Goal: the learner comes back and faces a question they have not seen.

- [x] Scheduling from observed, unaided results. Self-rating never moves the
      schedule.
- [x] Seven cases per skill, enough for the first session, three returns and two
      extra visits.
- [x] A new case on each return. A case is never repeated for one learner.
- [x] Return email that contains the question itself.
- [x] A missed return leads to a smaller repair and an earlier next visit.
- [x] The new home: one thing to do, then the cloth.
- [x] The day 30 receipt, private by default, with an explicit share action.

How the schedule works:

| What happened | Next visit |
| --- | --- |
| First session, any result | 2 days later |
| Return solved with no help | The next gap: 5 days, then 23 days |
| Return solved with a hint or follow-up | 3 days later, same stage |
| Return missed or not judged | The next day, same stage |
| Day 30 solved with no help | Finished, with a receipt |
| No unseen case left | Stops, and says so |

A due return comes before anything else on the home page. Emails go out between
8:00 and 20:00 in the learner's time zone, at most one a day and one for each due
date, and can be turned off in settings. Sharing a receipt saves an image that is
drawn on the learner's device; there is no public page.

The new home is at `/`. Reading is at `/reading`.

Exit gate: a learner can go from first attempt to receipt in a time-shifted
test, and the receipt numbers match the stored attempts.

## Phase 4: The new face

Goal: everything a visitor or learner sees tells the same story.

- [x] Landing page with a real question that works before sign-up, with strict
      rate limits. An answer carries over into the new account.
- [x] Navigation reduced to Today, Skills and Reading.
- [x] Lessons become reference reading, offered after an attempt.
- [x] Personal sites and publishing move into settings.
- [x] Remove the mountains, the 3D artwork, "Dossier", "Stream" and "Digital
      atelier" from the interface.
- [x] A page that explains the evidence, including its limits.
- [x] Free beta: billing hidden, usage limits per person, clear privacy text for
      stored answers.
- [x] Accessibility and phone review of every new screen.

How the question before sign-up works: the page makes a random code and keeps it
in the browser. We store the answer under a one-way hash of that code. Signing up
moves the answer into the new account, and answers nobody claims are deleted after
7 days. One address can send 20 answers an hour, and everyone together 2,000 a
day.

The eight old marketing pages now redirect to pages that still exist. Lessons ask
their first question before showing the text. The review covered every page at
360, 390 and 1440 pixels wide: labels, headings, contrast, focus, tap size and
sideways scrolling. It was done with a script and by eye, not with a screen
reader.

Exit gate: open the beta to a small invited group, then publicly.

## Phase 5: Proof

Goal: find out whether the loop beats a good lesson for the same time.

- [ ] Write down the plan before collecting data.
- [ ] Each learner's missed skills are split at random between the new loop and
      a cited lesson with ordinary review, with equal active time.
- [ ] Day 30 test on unseen cases, no help. People grade a sample without
      knowing which method was used.
- [ ] Plan for about 90 people finishing, and count dropouts as misses.
- [ ] Publish the result either way.

What would prove us wrong: no difference at day 30, a gain only on questions
that look like the practice, or a gain only among those who stayed while more
people left.

This needs three reviewed subjects. We have one, so writing two more packs is the
first job of this phase.

## Phase 6: Any topic

Goal: a learner types a subject and gets a pack good enough to trust.

- [ ] Generate packs from the existing source pipeline: skills, misconceptions,
      cases and rubrics, with citations.
- [ ] An independent check solves each case without seeing the rubric. Cases
      where it disagrees are dropped.
- [ ] Show learners when a pack is generated and has not been reviewed.
- [ ] Real wrong answers improve the misconception list, with consent.

Exit gate: generated packs meet the Phase 1 thresholds on a new labeled set.

## Phase 7: Signature experiences

- [ ] **Your Wrong Twin:** a week later, a character argues the learner's own
      old mistake in a new setting. Always ends with the correction.
- [ ] **Read Only the Gap:** paste a paper or chapter, answer five questions,
      and see it folded down to what is new. Folds stay visible.
- [ ] **Sabotaged Expert:** find the one planted flaw in a polished analysis. A
      second check confirms there is only one.

Ship one at a time. Keep it only if day 30 results or return visits improve.

## Phase 8: Long bets

- [ ] **The Long Case:** one evolving situation over 30 days, with its state in
      Postgres rather than in a prompt.
- [ ] **Competing explanations:** several repairs per mistake, keeping the one
      that helps people pass the next unseen case. Needs many learners first.

## Rules for every phase

- Small commits, each one passing its tests. One branch per phase.
- Grading errors become new labeled cases. Old cases are never edited to make a
  model pass.
- No invented numbers in the interface.
- Learner answers are private. They never go to analytics or logs.
- A learner can always disagree with a diagnosis.

## Open risks

| Risk | What we do |
| --- | --- |
| The model misjudges a correct answer | Two gradings, "unsure", dispute, Phase 1 gate |
| Answers take too long | Direct calls outside the lesson worker, measured in Phase 1 |
| Learners do not return | Phase 3 before marketing; return rate reported with every result |
| Free use is abused | Limits per account and per address, and the daily model budget |
| One subject is too narrow to attract people | Two more reviewed packs at the start of Phase 5 |
