package practice

import (
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"slices"
	"sync"
	"time"

	"github.com/VatsalP117/learnloom/internal/dossier"
)

// Phase 1 exit gates. They are product promises: a failing result changes the
// prompts, rubrics or model, not these numbers.
const (
	gateMinimumAccuracy         = 0.90
	gateMaximumWrongfulFailures = 0.05
	gateMaximumWrongfulPasses   = 0.10
	gateMinimumNaming           = 0.80
	gateMaximumUnsure           = 0.15
	gateMedianLatency           = 5 * time.Second
	gateSlowLatency             = 12 * time.Second
)

// AnswerSet is a labeled set of learner answers for one pack.
type AnswerSet struct {
	Version     string          `json:"version"`
	PackID      string          `json:"packId"`
	PackVersion string          `json:"packVersion"`
	LabelStatus string          `json:"labelStatus"`
	Answers     []LabeledAnswer `json:"answers"`
}

type LabeledAnswer struct {
	ID                       string   `json:"id"`
	CaseID                   string   `json:"caseId"`
	Answer                   string   `json:"answer"`
	ExpectedOutcome          Outcome  `json:"expectedOutcome"`
	AcceptedMisconceptionIDs []string `json:"acceptedMisconceptionIds"`
	Tag                      string   `json:"tag"`
}

// ParseAnswerSet decodes a labeled set and checks it against its pack.
func ParseAnswerSet(raw []byte, pack Pack) (AnswerSet, error) {
	var set AnswerSet
	if err := decodeStrict(raw, &set); err != nil {
		return AnswerSet{}, fmt.Errorf("decode answer set: %w", err)
	}
	if blank(set.Version) || set.PackID != pack.ID || set.PackVersion != pack.Version {
		return AnswerSet{}, fmt.Errorf(
			"answer set %q is for pack %q version %q, not %q version %q",
			set.Version, set.PackID, set.PackVersion, pack.ID, pack.Version,
		)
	}
	if set.LabelStatus != "product_labeled" && set.LabelStatus != "human_reviewed" {
		return AnswerSet{}, fmt.Errorf("answer set has invalid label status %q", set.LabelStatus)
	}
	ids, outcomes := idSet{}, map[string]map[Outcome]bool{}
	for _, answer := range set.Answers {
		if err := ids.add("answer", answer.ID); err != nil {
			return AnswerSet{}, err
		}
		skill, _, ok := pack.FindCase(answer.CaseID)
		if !ok {
			return AnswerSet{}, fmt.Errorf("answer %q uses unknown case %q", answer.ID, answer.CaseID)
		}
		if blank(answer.Answer, answer.Tag) {
			return AnswerSet{}, fmt.Errorf("answer %q is incomplete", answer.ID)
		}
		switch answer.ExpectedOutcome {
		case OutcomeSolved, OutcomeIncomplete:
			if len(answer.AcceptedMisconceptionIDs) != 0 {
				return AnswerSet{}, fmt.Errorf("answer %q names a misconception but is not missed", answer.ID)
			}
		case OutcomeMissed:
			if len(answer.AcceptedMisconceptionIDs) == 0 {
				return AnswerSet{}, fmt.Errorf("answer %q is missed without a misconception", answer.ID)
			}
			for _, id := range answer.AcceptedMisconceptionIDs {
				if _, known := skill.FindMisconception(id); !known {
					return AnswerSet{}, fmt.Errorf("answer %q accepts unknown misconception %q", answer.ID, id)
				}
			}
		default:
			return AnswerSet{}, fmt.Errorf("answer %q has invalid expected outcome %q", answer.ID, answer.ExpectedOutcome)
		}
		if outcomes[skill.ID] == nil {
			outcomes[skill.ID] = map[Outcome]bool{}
		}
		outcomes[skill.ID][answer.ExpectedOutcome] = true
	}
	for _, skill := range pack.Skills {
		for _, outcome := range []Outcome{OutcomeSolved, OutcomeMissed, OutcomeIncomplete} {
			if !outcomes[skill.ID][outcome] {
				return AnswerSet{}, fmt.Errorf("skill %q has no %s answer", skill.ID, outcome)
			}
		}
	}
	return set, nil
}

// AnswerResult is one graded answer from an evaluation run.
type AnswerResult struct {
	Answer    LabeledAnswer
	Diagnosis Diagnosis
	Latency   time.Duration
}

// Report summarizes how far a model can be trusted with learner answers.
type Report struct {
	Results []AnswerResult
	Rates   []Rate
	Median  time.Duration
	Slow    time.Duration
	Usage   dossier.ModelUsage
}

// Rate is one measured share together with its gate.
type Rate struct {
	Name    string
	Count   int
	Total   int
	Gate    float64
	AtLeast bool
}

func (r Rate) Value() float64 {
	if r.Total == 0 {
		return 0
	}
	return float64(r.Count) / float64(r.Total)
}

// Passed is false when nothing was measured: no evidence is not a pass.
func (r Rate) Passed() bool {
	if r.Total == 0 {
		return false
	}
	if r.AtLeast {
		return r.Value() >= r.Gate
	}
	return r.Value() <= r.Gate
}

// Evaluate diagnoses every labeled answer, running at most parallel at a time.
func Evaluate(ctx context.Context, diagnoser *Diagnoser, pack Pack, set AnswerSet, parallel int) (Report, error) {
	if len(set.Answers) == 0 {
		return Report{}, errors.New("answer set is empty")
	}
	results := make([]AnswerResult, len(set.Answers))
	failures := make([]error, len(set.Answers))
	slots := make(chan struct{}, max(1, parallel))
	var wait sync.WaitGroup
	for index, answer := range set.Answers {
		skill, item, ok := pack.FindCase(answer.CaseID)
		if !ok {
			return Report{}, fmt.Errorf("answer %q uses unknown case %q", answer.ID, answer.CaseID)
		}
		wait.Add(1)
		go func() {
			defer wait.Done()
			slots <- struct{}{}
			defer func() { <-slots }()
			started := time.Now()
			diagnosis, err := diagnoser.Diagnose(ctx, skill, item, answer.Answer)
			results[index] = AnswerResult{Answer: answer, Diagnosis: diagnosis, Latency: time.Since(started)}
			failures[index] = err
		}()
	}
	wait.Wait()
	if err := errors.Join(failures...); err != nil {
		return Report{}, err
	}
	return summarize(results), nil
}

func summarize(results []AnswerResult) Report {
	accuracy := Rate{Name: "Decided verdicts that match the label", Gate: gateMinimumAccuracy, AtLeast: true}
	wrongfulFailures := Rate{Name: "Correct answers marked wrong", Gate: gateMaximumWrongfulFailures}
	wrongfulPasses := Rate{Name: "Wrong or incomplete answers marked correct", Gate: gateMaximumWrongfulPasses}
	naming := Rate{Name: "Diagnosed mistakes with the right name", Gate: gateMinimumNaming, AtLeast: true}
	unsure := Rate{Name: "Answers left unsure", Gate: gateMaximumUnsure, Total: len(results)}
	report := Report{Results: results}
	latencies := make([]time.Duration, 0, len(results))
	for _, result := range results {
		want, got := result.Answer.ExpectedOutcome, result.Diagnosis.Outcome
		latencies = append(latencies, result.Latency)
		report.Usage = addUsage(report.Usage, result.Diagnosis.Usage)
		if got == OutcomeUnsure {
			unsure.Count++
		} else {
			accuracy.Total++
			if got == want {
				accuracy.Count++
			}
		}
		if want == OutcomeSolved {
			wrongfulFailures.Total++
			if got == OutcomeMissed {
				wrongfulFailures.Count++
			}
		} else {
			wrongfulPasses.Total++
			if got == OutcomeSolved {
				wrongfulPasses.Count++
			}
		}
		if want == OutcomeMissed && got == OutcomeMissed {
			naming.Total++
			if slices.Contains(result.Answer.AcceptedMisconceptionIDs, result.Diagnosis.MisconceptionID) {
				naming.Count++
			}
		}
	}
	slices.Sort(latencies)
	report.Median = percentile(latencies, 0.50)
	report.Slow = percentile(latencies, 0.95)
	report.Rates = []Rate{accuracy, wrongfulFailures, wrongfulPasses, naming, unsure}
	return report
}

// percentile uses the nearest-rank method on sorted values.
func percentile(sorted []time.Duration, share float64) time.Duration {
	if len(sorted) == 0 {
		return 0
	}
	rank := int(math.Ceil(share*float64(len(sorted)))) - 1
	return sorted[min(max(rank, 0), len(sorted)-1)]
}

// Passed reports whether every Phase 1 gate holds.
func (r Report) Passed() bool {
	if len(r.Results) == 0 || r.Median > gateMedianLatency || r.Slow > gateSlowLatency {
		return false
	}
	for _, rate := range r.Rates {
		if !rate.Passed() {
			return false
		}
	}
	return true
}

// WriteMarkdown writes the result and every answer that needs a look. It is for
// labeled sets only, never for real learner answers.
func (r Report) WriteMarkdown(output io.Writer) error {
	writer := &errorWriter{output: output}
	writer.printf("| Measure | Result | Gate | |\n| --- | --- | --- | --- |\n")
	for _, rate := range r.Rates {
		direction := "at most"
		if rate.AtLeast {
			direction = "at least"
		}
		writer.printf("| %s | %.0f%% (%d of %d) | %s %.0f%% | %s |\n", rate.Name,
			rate.Value()*100, rate.Count, rate.Total, direction, rate.Gate*100, passLabel(rate.Passed()))
	}
	writer.printf("| Half of diagnoses finish within | %.1fs | %.0fs | %s |\n",
		r.Median.Seconds(), gateMedianLatency.Seconds(), passLabel(r.Median <= gateMedianLatency))
	writer.printf("| 95%% of diagnoses finish within | %.1fs | %.0fs | %s |\n",
		r.Slow.Seconds(), gateSlowLatency.Seconds(), passLabel(r.Slow <= gateSlowLatency))
	writer.printf("\nTokens: %d in, %d out, across %d answers.\n",
		r.Usage.InputTokens, r.Usage.OutputTokens, len(r.Results))
	heading := false
	for _, result := range r.Results {
		answer, diagnosis := result.Answer, result.Diagnosis
		named := diagnosis.Outcome != OutcomeMissed ||
			slices.Contains(answer.AcceptedMisconceptionIDs, diagnosis.MisconceptionID)
		if diagnosis.Outcome == answer.ExpectedOutcome && named {
			continue
		}
		if !heading {
			writer.printf("\n## Answers to look at\n\n")
			heading = true
		}
		writer.printf("- `%s` (%s): expected %s, got %s", answer.ID, answer.Tag, answer.ExpectedOutcome, diagnosis.Outcome)
		if diagnosis.MisconceptionID != "" {
			writer.printf(", named `%s` from %q", diagnosis.MisconceptionID, diagnosis.Quote)
		}
		for _, cause := range diagnosis.Causes {
			writer.printf("; %v", cause)
		}
		writer.printf("\n")
	}
	return writer.err
}

func passLabel(passed bool) string {
	if passed {
		return "pass"
	}
	return "**fail**"
}

type errorWriter struct {
	output io.Writer
	err    error
}

func (w *errorWriter) printf(format string, values ...any) {
	if w.err == nil {
		_, w.err = fmt.Fprintf(w.output, format, values...)
	}
}
