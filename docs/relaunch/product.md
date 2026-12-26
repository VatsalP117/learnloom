# Product and evidence

## Positioning

**Everything got faster. Except learning.**

Learnloom finds the one thing you have wrong, fixes only that, and checks that
you still know it a month later.

AI made answers instant, and instant answers can replace the thinking that makes
learning stick. What AI can remove is wasted study: covering what you already
know, not knowing what you misunderstand, waiting for feedback, and never being
tested again. It cannot remove effort, sleep or time between sessions, and we
say so.

The first audience is people in tech who need to judge data and AI claims.

## The loop

1. **Attempt.** A realistic problem comes before any teaching. The learner
   answers in their own words and says how sure they are.
2. **Find the break.** We mark the exact phrase where the reasoning fails.
3. **Mend.** A short, sourced repair of that one thing.
4. **New case.** A different situation that needs the same idea, with less help.
5. **Return cold.** Days 2, 7 and 30, each with a question not seen before.

### Example

*Minute 0.* "Version B got 8% more signups, p = 0.04. A colleague says there is
a 96% chance B is better. Do you ship it?"

*Minute 3.* "Yes. p is 0.04, so there's only a 4% chance this is luck."

*Minute 5.* The phrase "only a 4% chance this is luck" is marked. The repair: if
B did nothing at all, a gap at least this big would still show up in about 4 of
100 tests.

*Minute 8.* A medical trial with the same trap.

*Day 30.* An unseen case, no help. The receipt shows both answers side by side
with the total minutes studied.

## What the current product gets wrong

- It produces more reading. The public example is about 1,600 words with nowhere
  to type an answer.
- Learners grade themselves, and that rating drives the schedule and the concept
  scores (`internal/store/reviews.go`).
- Every retrieval prompt is tagged with every concept in the lesson, so a miss
  cannot be traced to a specific gap (`internal/dossier/learning_contract.go`).

We keep source discovery, citations, the skeptical review stage, stored answers
and email.

## Evidence

"Checked" means the abstract or a primary summary was read for this roadmap on
26 December 2026. "Reported" means it came from research notes and must be
checked against the paper before it appears in public copy.

| Finding | Status | Limits |
| --- | --- | --- |
| Trying a problem before instruction beats instruction first, g = 0.36 across 53 studies ([Sinha and Kapur](https://ouci.dntb.gov.ua/works/4KnMgZq7)) | Checked | Weaker or reversed for young children |
| Students given an ordinary AI chat tool scored 17% lower once it was removed ([Bastani et al.](https://ideas.repec.org/a/nas/journl/v122y2025pe2422633122.html)) | Checked | One school in Turkey, mathematics |
| A purpose-built AI tutor produced more learning in less time than an active class ([Kestin et al.](https://pmc.ncbi.nlm.nih.gov/articles/PMC12179260/)) | Checked | 194 students, one physics course at Harvard |
| Repeated recall to a standard across spaced sessions keeps knowledge weeks later ([Dunlosky et al.](https://www.unh.edu/teaching-learning-resource-hub/sites/default/files/media/2023-06/itow-successive-relearning-dunlosky-greve-badali-wissman-rawson.pdf)) | Checked, without exact figures | Mostly definitions |
| Learners in active sessions learn more but feel they learn less ([Deslauriers et al.](https://openlab.citytech.cuny.edu/gamelab/files/2023/01/Deslauriersa-et-al-2019.pdf)) | Reported | Physics, immediate test |
| Beginners benefit from strong guidance; experts are slowed by it ([Tetzlaff et al.](https://d-nb.info/1398457086/34)) | Reported | Results vary widely |
| Confident errors are corrected readily but can return ([Butler et al.](https://pubmed.ncbi.nlm.nih.gov/21989771/)) | Reported | General-knowledge facts |
| The best gap between reviews grows with how long you need to remember ([Cepeda et al.](https://pubmed.ncbi.nlm.nih.gov/19076480/)) | Reported | Facts, not complex skills |

Do not use Bloom's "two sigma" claim. Later work has not reproduced it.

## Durable skills per hour

```text
skills missed at the first attempt, then solved unaided on an unseen case
at the day 30 return
---------------------------------------------------------------------------
all active hours: diagnosis, repair, practice and returns
```

Always show the day 30 pass rate and the number of people who did not return
beside it.

## What we will not build

- An open chat tutor. It is crowded, and it leaves the learner to know what to
  ask.
- Instant course generation. It creates more to read.
- A knowledge graph for learners. It shows what the system believes, not what the
  learner can do.
- Streaks and points as the main reward. They reward attendance.
