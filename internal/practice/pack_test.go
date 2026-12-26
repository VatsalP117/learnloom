package practice

import (
	"encoding/json"
	"strings"
	"testing"
)

func loadTestPack(t *testing.T) Pack {
	t.Helper()
	pack, err := LoadPack("ab-tests")
	if err != nil {
		t.Fatal(err)
	}
	return pack
}

func TestLoadPackHasEightSkills(t *testing.T) {
	t.Parallel()
	if pack := loadTestPack(t); len(pack.Skills) != 8 {
		t.Fatalf("pack has %d skills, want 8", len(pack.Skills))
	}
}

func TestLoadPackRejectsUnsafeIDs(t *testing.T) {
	t.Parallel()
	for _, id := range []string{"", "../ab-tests", "ab-tests.json", "missing"} {
		if _, err := LoadPack(id); err == nil {
			t.Errorf("LoadPack(%q) succeeded", id)
		}
	}
}

func TestPackValidationRejectsBrokenPacks(t *testing.T) {
	t.Parallel()
	tests := map[string]struct {
		change func(*Pack)
		want   string
	}{
		"unknown source":     {func(p *Pack) { p.Skills[0].Misconceptions[0].SourceIDs = []string{"nope"} }, "unknown source"},
		"no source":          {func(p *Pack) { p.Skills[0].Misconceptions[0].SourceIDs = nil }, "no source"},
		"insecure source":    {func(p *Pack) { p.Sources[0].URL = "http://example.com" }, "HTTPS"},
		"too few cases":      {func(p *Pack) { p.Skills[0].Cases = p.Skills[0].Cases[:2] }, "at least 3"},
		"repeated case":      {func(p *Pack) { p.Skills[1].Cases[0].ID = p.Skills[0].Cases[0].ID }, "duplicated"},
		"no essentials":      {func(p *Pack) { p.Skills[0].Cases[0].Essentials = nil }, "no essentials"},
		"missing repair":     {func(p *Pack) { p.Skills[0].Misconceptions[0].Mend = " " }, "incomplete"},
		"bad review status":  {func(p *Pack) { p.ReviewStatus = "trust me" }, "review status"},
		"missing follow-up":  {func(p *Pack) { p.Skills[0].Cases[0].Essentials[0].FollowUp = "" }, "incomplete"},
		"no misconceptions":  {func(p *Pack) { p.Skills[0].Misconceptions = nil }, "misconception"},
		"no skills":          {func(p *Pack) { p.Skills = nil }, "no skills"},
		"duplicate skill ID": {func(p *Pack) { p.Skills[1].ID = p.Skills[0].ID }, "duplicated"},
	}
	for name, test := range tests {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			pack := loadTestPack(t)
			test.change(&pack)
			err := pack.Validate()
			if err == nil || !strings.Contains(err.Error(), test.want) {
				t.Fatalf("Validate() = %v, want an error containing %q", err, test.want)
			}
		})
	}
}

func TestParsePackRejectsUnknownFields(t *testing.T) {
	t.Parallel()
	raw, err := json.Marshal(loadTestPack(t))
	if err != nil {
		t.Fatal(err)
	}
	broken := strings.Replace(string(raw), `"version"`, `"typo":true,"version"`, 1)
	if _, err := ParsePack([]byte(broken)); err == nil {
		t.Fatal("pack with an unknown field was accepted")
	}
}
