# Diagnosis evaluation

`diagnosis-v1` checks whether Learnloom can be trusted to read a learner's
written answer. It holds 60 answers to the A/B testing pack: 24 correct, 26 with
a known mistake and 10 incomplete. Some are correct but blunt or misspelled,
some are wrong but well written, and four try to instruct the grader.

The answers were written for this set; they do not come from learners. Labels
are `product_labeled` until a named person reviews them.

`diagnosis-hard-v1` adds 40 harder answers: right conclusions for the wrong
reason, correct answers that quote the mistake, answers that sound corrected but
are not, skipped steps, jargon, French and Spanish. Pass it with
`-answers internal/practice/testdata/diagnosis-hard-v1.json`. Judge a model on
both sets.

`diagnosis-returns-v1` covers the 32 cases added for returns, with 74 answers.
See the [first results](../release-evidence/2026-12-26-return-cases.md).

## Check the files

```bash
go run ./cmd/practice-eval -validate-only
```

## Measure a model

This makes about 120 to 180 short model calls. Set `MODEL_API_KEY` in your
shell, then run:

```bash
go run ./cmd/practice-eval -require-gates
```

`MODEL_BASE_URL` and `MODEL_NAME` default to DeepSeek and `deepseek-v4-flash`.
The report lists every gate and every answer that was graded differently from
its label. The gates are in the
[relaunch roadmap](../relaunch/README.md#phase-1-trustworthy-diagnosis).

## Reading the result

- With 24 correct answers, one marked wrong is 4% and two are 8%. A pass means
  "no obvious problem", not a precise error rate. Grow the set before relying on
  small differences between models.
- Run it three times before trusting a pass. Model replies vary.
- Prompts tuned against this set need new answers to test them fairly.

## Changing the set

- Add answers that were graded badly. Never edit or relabel one to make a model
  pass. If a label is really wrong, say why in the commit.
- Real learner answers need consent and must be rewritten to remove anything
  personal before they are added.
- Change the pack version when a case, essential or misconception changes, and
  recheck the labels.
