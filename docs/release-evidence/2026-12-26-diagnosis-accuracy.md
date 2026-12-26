# Diagnosis accuracy, 26 December 2026

Model `deepseek-v4-flash`, pack `ab-tests` version 1. Each set was run three
times. No prompt was changed between runs or after seeing a result.

| Measure | Gate | Ordinary set, 60 answers | Hard set, 40 answers |
| --- | --- | --- | --- |
| Verdicts that match the label | at least 90% | 100%, 100%, 100% | 98%, 98%, 100% |
| Correct answers marked wrong | at most 5% | 0 of 24, each run | 0 of 16, each run |
| Wrong or incomplete answers marked correct | at most 10% | 0 of 36, each run | 1, 1 and 0 of 24 |
| Mistakes given the right name | at least 80% | 100%, 100%, 100% | 94%, 100%, 94% |
| Answers left unsure | at most 15% | 0%, 0%, 0% | 0%, 0%, 0% |
| Half finish within | 5s | 0.9s, 1.0s, 0.9s | 1.1s, 1.2s, 1.1s |
| 95% finish within | 12s | 1.9s, 2.1s, 1.6s | 3.1s, 2.6s, 1.9s |

Every measured gate passed. One ordinary run used about 55,000 input and 13,000
output tokens, or roughly 1,150 tokens per answer.

## What went wrong

- `p-drug-headline-2`: "P(data | H0) is being confused with something else" was
  passed as complete in two of three runs. It hints at the idea without saying
  it. This is a borderline label.
- `peek-day-nine-2`: the peeking mistake was found each time, but named as
  "extend until significant" instead of "stop when significant" in two runs. The
  two overlap, and the repairs are similar.

## What this does not show

- The pack, the answers and the labels were all written by the same author, an
  AI model, and no person has reviewed them. Real learners will be messier.
- Forty different correct answers with no wrongful failure is consistent with a
  true rate as high as about 7%. Repeating runs does not lower that figure,
  because the answers are the same.
- "Unsure" was never used, so that path is tested only with simulated replies.
- Response times were measured from one laptop, not from the production server.

Phase 1 is not complete until a person reviews the pack and labels. Real answers
from the first testers in Phase 2 should be the next labeled set.
