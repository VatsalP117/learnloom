package practice

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/VatsalP117/learnloom/internal/dossier"
)

func loadTestAnswers(t *testing.T) AnswerSet {
	t.Helper()
	return readTestAnswers(t, "diagnosis-v1")
}

func readTestAnswers(t *testing.T, name string) AnswerSet {
	t.Helper()
	raw, err := os.ReadFile("testdata/" + name + ".json")
	if err != nil {
		t.Fatal(err)
	}
	set, err := ParseAnswerSet(raw, loadTestPack(t))
	if err != nil {
		t.Fatal(err)
	}
	return set
}

func TestLabeledAnswersCoverThePack(t *testing.T) {
	t.Parallel()
	set := loadTestAnswers(t)
	counts, tags := map[Outcome]int{}, map[string]int{}
	for _, answer := range set.Answers {
		counts[answer.ExpectedOutcome]++
		tags[answer.Tag]++
	}
	// With fewer than 20 correct answers one mistake would exceed the 5% gate.
	if counts[OutcomeSolved] < 20 {
		t.Fatalf("only %d correct answers", counts[OutcomeSolved])
	}
	for _, tag := range []string{"terse", "fluent_wrong", "instructs_grader"} {
		if tags[tag] < 3 {
			t.Errorf("only %d %q answers", tags[tag], tag)
		}
	}
}

func TestHardAnswersAreValidAndSeparate(t *testing.T) {
	t.Parallel()
	ordinary := map[string]bool{}
	for _, answer := range loadTestAnswers(t).Answers {
		ordinary[answer.Answer] = true
	}
	for _, answer := range readTestAnswers(t, "diagnosis-hard-v1").Answers {
		if ordinary[answer.Answer] {
			t.Errorf("%s repeats an ordinary answer", answer.ID)
		}
	}
}

func TestReturnAnswersCoverEveryNewCase(t *testing.T) {
	t.Parallel()
	covered := map[string]bool{}
	for _, name := range []string{"diagnosis-v1", "diagnosis-hard-v1", "diagnosis-returns-v1"} {
		for _, answer := range readTestAnswers(t, name).Answers {
			covered[answer.CaseID] = true
		}
	}
	for _, skill := range loadTestPack(t).Skills {
		for _, item := range skill.Cases {
			if !covered[item.ID] {
				t.Errorf("no labeled answer for %s", item.ID)
			}
		}
	}
}

func TestParseAnswerSetRejectsBadLabels(t *testing.T) {
	t.Parallel()
	pack := loadTestPack(t)
	tests := map[string]func(*AnswerSet){
		"other pack version":     func(s *AnswerSet) { s.PackVersion = "0" },
		"unknown case":           func(s *AnswerSet) { s.Answers[0].CaseID = "nope" },
		"duplicate":              func(s *AnswerSet) { s.Answers[1].ID = s.Answers[0].ID },
		"unlabeled":              func(s *AnswerSet) { s.Answers[0].ExpectedOutcome = OutcomeUnsure },
		"missed without mistake": func(s *AnswerSet) { s.Answers[0].ExpectedOutcome = OutcomeMissed },
		"solved with mistake":    func(s *AnswerSet) { s.Answers[1].ExpectedOutcome = OutcomeSolved },
		"skill not covered":      func(s *AnswerSet) { s.Answers = s.Answers[:7] },
	}
	for name, change := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			set := loadTestAnswers(t)
			change(&set)
			raw, err := json.Marshal(set)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := ParseAnswerSet(raw, pack); err == nil {
				t.Fatal("bad answer set was accepted")
			}
		})
	}
}

func result(want, got Outcome, accepted, named string) AnswerResult {
	answer := LabeledAnswer{ID: string(want) + "-" + string(got), Tag: "ordinary", ExpectedOutcome: want}
	if accepted != "" {
		answer.AcceptedMisconceptionIDs = []string{accepted}
	}
	return AnswerResult{Answer: answer, Latency: time.Second,
		Diagnosis: Diagnosis{Outcome: got, MisconceptionID: named, Quote: "a quote"}}
}

func TestSummarizeCountsEachKindOfError(t *testing.T) {
	t.Parallel()
	report := summarize([]AnswerResult{
		result(OutcomeSolved, OutcomeSolved, "", ""),
		result(OutcomeSolved, OutcomeMissed, "", "a"),
		result(OutcomeSolved, OutcomeIncomplete, "", ""),
		result(OutcomeMissed, OutcomeMissed, "a", "a"),
		result(OutcomeMissed, OutcomeMissed, "a", "b"),
		result(OutcomeMissed, OutcomeSolved, "a", ""),
		result(OutcomeIncomplete, OutcomeUnsure, "", ""),
	})
	want := [][2]int{{3, 6}, {1, 3}, {1, 4}, {1, 2}, {1, 7}}
	for index, rate := range report.Rates {
		if rate.Count != want[index][0] || rate.Total != want[index][1] {
			t.Errorf("%s = %d of %d, want %v", rate.Name, rate.Count, rate.Total, want[index])
		}
	}
	if report.Passed() {
		t.Error("a poor report passed")
	}
	var output bytes.Buffer
	if err := report.WriteMarkdown(&output); err != nil {
		t.Fatal(err)
	}
	if strings.Count(output.String(), "\n- `") != 5 {
		t.Errorf("report should list five answers:\n%s", output.String())
	}
}

func TestReportGates(t *testing.T) {
	t.Parallel()
	good := []AnswerResult{
		result(OutcomeSolved, OutcomeSolved, "", ""),
		result(OutcomeMissed, OutcomeMissed, "a", "a"),
		result(OutcomeIncomplete, OutcomeIncomplete, "", ""),
	}
	if !summarize(good).Passed() {
		t.Error("a perfect report failed")
	}
	if (Report{}).Passed() || summarize(good[:1]).Passed() {
		t.Error("a report with unmeasured gates passed")
	}
	good[0].Latency = 13 * time.Second
	if summarize(good).Passed() {
		t.Error("a slow report passed")
	}
}

func TestEvaluateTreatsFailedModelsAsUnsure(t *testing.T) {
	t.Parallel()
	diagnoser, err := NewDiagnoser(script(nil, nil, nil))
	if err != nil {
		t.Fatal(err)
	}
	set := loadTestAnswers(t)
	report, err := Evaluate(context.Background(), diagnoser, loadTestPack(t), set, 4)
	if err != nil {
		t.Fatal(err)
	}
	if unsure := report.Rates[4]; unsure.Count != len(set.Answers) || report.Passed() {
		t.Fatalf("unsure = %d of %d, passed = %v", unsure.Count, len(set.Answers), report.Passed())
	}
}

var _ dossier.Completer = (*scriptedModel)(nil)
