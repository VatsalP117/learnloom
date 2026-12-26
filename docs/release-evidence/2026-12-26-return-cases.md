# Diagnosis of the return cases, 26 December 2026

Pack `ab-tests` version 2 adds four cases to each skill. This measures whether
answers to the new cases are read as well as answers to the old ones.

- Model: `deepseek-v4-flash`. Prompts unchanged since Phase 1.
- Answers: `diagnosis-returns-v1`, 74 answers, committed before the first run.
- Runs: three, all with the same result.

| Measure | Result | Gate |
| --- | --- | --- |
| Decided verdicts that match the label | 73 of 74 | at least 90% |
| Correct answers marked wrong | 0 of 32 | at most 5% |
| Wrong or incomplete answers marked correct | 0 of 42 | at most 10% |
| Mistakes given the right name | 31 of 32 | at least 80% |
| Left unsure | 0 of 74 | at most 15% |
| Median and 95th percentile time | 0.9 s, up to 1.8 s | 5 s, 12 s |

One correct answer was read as incomplete each time (`n-restaurant-1`), so that
learner would get a follow-up question.

The answers here are ordinary ones. There is no harder set for the new cases yet.
AI wrote the cases, the answers and the labels, and no expert has reviewed them,
so this shows the model agrees with our labels, not that the labels are right.
