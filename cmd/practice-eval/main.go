// Command practice-eval measures answer diagnosis against a labeled set.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"time"

	"github.com/VatsalP117/learnloom/internal/dossier"
	"github.com/VatsalP117/learnloom/internal/practice"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintf(os.Stderr, "practice-eval: %v\n", err)
		os.Exit(1)
	}
}

func run() error {
	packID := flag.String("pack", "ab-tests", "skill pack ID")
	answersPath := flag.String("answers", "internal/practice/testdata/diagnosis-v1.json", "labeled answer set")
	parallel := flag.Int("parallel", 4, "answers to diagnose at the same time")
	timeout := flag.Duration("timeout", 10*time.Minute, "limit for the whole run")
	validateOnly := flag.Bool("validate-only", false, "check the pack and labels without calling a model")
	requireGates := flag.Bool("require-gates", false, "exit non-zero unless every gate passes")
	flag.Parse()
	if *parallel < 1 || *parallel > 32 {
		return errors.New("-parallel must be between 1 and 32")
	}

	pack, err := practice.LoadPack(*packID)
	if err != nil {
		return err
	}
	raw, err := os.ReadFile(*answersPath)
	if err != nil {
		return err
	}
	set, err := practice.ParseAnswerSet(raw, pack)
	if err != nil {
		return err
	}
	if *validateOnly {
		fmt.Printf("%s: %d skills, %s. %s: %d answers, %s.\n",
			pack.Name, len(pack.Skills), pack.ReviewStatus, set.Version, len(set.Answers), set.LabelStatus)
		return nil
	}

	modelName := environment("MODEL_NAME", "deepseek-v4-flash")
	model, err := dossier.NewOpenAIModel(dossier.ModelConfig{
		BaseURL: environment("MODEL_BASE_URL", "https://api.deepseek.com"),
		APIKey:  os.Getenv("MODEL_API_KEY"), Model: modelName,
		StructuredOutput: true, MaxTokens: 4096, Timeout: 30 * time.Second, Retries: 1,
		// Two readings run together, so waiting for a slot would distort timing.
		MaxConcurrency: *parallel * 2,
	})
	if err != nil {
		return err
	}
	diagnoser, err := practice.NewDiagnoser(model)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt)
	defer stop()
	ctx, cancel := context.WithTimeout(ctx, *timeout)
	defer cancel()
	report, err := practice.Evaluate(ctx, diagnoser, pack, set, *parallel)
	if err != nil {
		return err
	}
	fmt.Printf("# Diagnosis report\n\nModel `%s`, pack `%s` version %s (%s), answers `%s` (%s), %s.\n\n",
		modelName, pack.ID, pack.Version, pack.ReviewStatus, set.Version, set.LabelStatus,
		time.Now().UTC().Format("2 January 2006"))
	if err := report.WriteMarkdown(os.Stdout); err != nil {
		return err
	}
	if *requireGates && !report.Passed() {
		return errors.New("one or more gates failed")
	}
	return nil
}

func environment(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}
